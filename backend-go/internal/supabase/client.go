package supabase

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

// Client is a lightweight, concurrent-safe client for Supabase PostgREST, Storage, and Auth APIs.
type Client struct {
	baseURL        string
	serviceRoleKey string
	httpClient     *http.Client
}

// NewClient creates a Supabase client using the project URL and service role key.
func NewClient(baseURL, serviceRoleKey string) *Client {
	return &Client{
		baseURL:        strings.TrimRight(baseURL, "/"),
		serviceRoleKey: serviceRoleKey,
		httpClient: &http.Client{
			Timeout: 30 * time.Second,
		},
	}
}

// DoREST performs an HTTP request against Supabase PostgREST (/rest/v1/<pathAndQuery>).
func (c *Client) DoREST(ctx context.Context, method, pathAndQuery string, body any, prefer string, out any) error {
	var bodyReader io.Reader
	if body != nil {
		raw, err := json.Marshal(body)
		if err != nil {
			return fmt.Errorf("marshal request body: %w", err)
		}
		bodyReader = bytes.NewReader(raw)
	}

	url := fmt.Sprintf("%s/rest/v1/%s", c.baseURL, strings.TrimLeft(pathAndQuery, "/"))
	req, err := http.NewRequestWithContext(ctx, method, url, bodyReader)
	if err != nil {
		return fmt.Errorf("create request: %w", err)
	}

	req.Header.Set("apikey", c.serviceRoleKey)
	req.Header.Set("Authorization", "Bearer "+c.serviceRoleKey)
	req.Header.Set("Content-Type", "application/json")
	if prefer != "" {
		req.Header.Set("Prefer", prefer)
	}

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return fmt.Errorf("supabase rest %s %s: %w", method, pathAndQuery, err)
	}
	defer resp.Body.Close()

	respBytes, err := io.ReadAll(resp.Body)
	if err != nil {
		return fmt.Errorf("read response: %w", err)
	}

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("supabase rest error (%d): %s", resp.StatusCode, strings.TrimSpace(string(respBytes)))
	}

	if out != nil && len(respBytes) > 0 {
		if err := json.Unmarshal(respBytes, out); err != nil {
			return fmt.Errorf("decode response: %w", err)
		}
	}
	return nil
}

// MoveStorageObject copies a file to destinationBucket/objectPath and deletes the source object on success.
func (c *Client) MoveStorageObject(ctx context.Context, sourceBucket, destBucket, objectPath string) error {
	if objectPath == "" || sourceBucket == destBucket {
		return nil
	}

	cleanPath := strings.TrimLeft(objectPath, "/")
	downloadURL := fmt.Sprintf("%s/storage/v1/object/authenticated/%s/%s", c.baseURL, sourceBucket, cleanPath)
	dlReq, err := http.NewRequestWithContext(ctx, http.MethodGet, downloadURL, nil)
	if err != nil {
		return err
	}
	dlReq.Header.Set("apikey", c.serviceRoleKey)
	dlReq.Header.Set("Authorization", "Bearer "+c.serviceRoleKey)

	dlResp, err := c.httpClient.Do(dlReq)
	if err != nil {
		return fmt.Errorf("download %s/%s: %w", sourceBucket, cleanPath, err)
	}
	defer dlResp.Body.Close()

	if dlResp.StatusCode == http.StatusNotFound {
		// Object might already have been moved; treat as idempotent.
		return nil
	}
	if dlResp.StatusCode < 200 || dlResp.StatusCode >= 300 {
		msg, _ := io.ReadAll(dlResp.Body)
		return fmt.Errorf("download %s/%s failed (%d): %s", sourceBucket, cleanPath, dlResp.StatusCode, string(msg))
	}

	fileBytes, err := io.ReadAll(dlResp.Body)
	if err != nil {
		return err
	}
	contentType := dlResp.Header.Get("Content-Type")
	if contentType == "" {
		contentType = "application/pdf"
	}

	uploadURL := fmt.Sprintf("%s/storage/v1/object/%s/%s", c.baseURL, destBucket, cleanPath)
	upReq, err := http.NewRequestWithContext(ctx, http.MethodPost, uploadURL, bytes.NewReader(fileBytes))
	if err != nil {
		return err
	}
	upReq.Header.Set("apikey", c.serviceRoleKey)
	upReq.Header.Set("Authorization", "Bearer "+c.serviceRoleKey)
	upReq.Header.Set("Content-Type", contentType)
	upReq.Header.Set("x-upsert", "true")

	upResp, err := c.httpClient.Do(upReq)
	if err != nil {
		return fmt.Errorf("upload %s/%s: %w", destBucket, cleanPath, err)
	}
	defer upResp.Body.Close()

	if upResp.StatusCode < 200 || upResp.StatusCode >= 300 {
		msg, _ := io.ReadAll(upResp.Body)
		return fmt.Errorf("upload %s/%s failed (%d): %s", destBucket, cleanPath, upResp.StatusCode, string(msg))
	}

	return c.DeleteStorageObject(ctx, sourceBucket, cleanPath)
}

// DeleteStorageObject removes a single object from a Supabase Storage bucket.
func (c *Client) DeleteStorageObject(ctx context.Context, bucket, objectPath string) error {
	if bucket == "" || objectPath == "" {
		return nil
	}
	cleanPath := strings.TrimLeft(objectPath, "/")
	url := fmt.Sprintf("%s/storage/v1/object/%s/%s", c.baseURL, bucket, cleanPath)
	req, err := http.NewRequestWithContext(ctx, http.MethodDelete, url, nil)
	if err != nil {
		return err
	}
	req.Header.Set("apikey", c.serviceRoleKey)
	req.Header.Set("Authorization", "Bearer "+c.serviceRoleKey)

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return fmt.Errorf("delete %s/%s: %w", bucket, cleanPath, err)
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusNotFound {
		return nil
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		msg, _ := io.ReadAll(resp.Body)
		return fmt.Errorf("delete %s/%s failed (%d): %s", bucket, cleanPath, resp.StatusCode, string(msg))
	}
	return nil
}

// AuthUser represents the minimal user payload returned by Supabase Auth /user.
type AuthUser struct {
	ID    string `json:"id"`
	Email string `json:"email"`
}

// VerifyUserJWT validates a user's Supabase access token and returns the authenticated user.
func (c *Client) VerifyUserJWT(ctx context.Context, bearerToken string) (*AuthUser, error) {
	url := fmt.Sprintf("%s/auth/v1/user", c.baseURL)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("apikey", c.serviceRoleKey)
	req.Header.Set("Authorization", "Bearer "+bearerToken)

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("invalid user token (%d)", resp.StatusCode)
	}

	var u AuthUser
	if err := json.NewDecoder(resp.Body).Decode(&u); err != nil {
		return nil, err
	}
	return &u, nil
}

