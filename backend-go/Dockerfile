FROM golang:1.24-alpine AS builder
WORKDIR /app
COPY go.mod ./
COPY cmd ./cmd
COPY internal ./internal
RUN CGO_ENABLED=0 GOOS=linux go build -ldflags="-s -w" -o /archiva-backend ./cmd/server

FROM alpine:3.21
RUN apk --no-cache add ca-certificates tzdata
COPY --from=builder /archiva-backend /usr/local/bin/archiva-backend
EXPOSE 8080
ENTRYPOINT ["/usr/local/bin/archiva-backend"]

