import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { generateAndUploadBoksQR } from '@/lib/server-boks'

export const dynamic = 'force-dynamic'

/**
 * PATCH /api/boks/[id]
 * Superadmin mengedit nomor box atau kapasitas maksimal box (Blueprint 3.5 & RENCANA-MIGRASI M5)
 */
export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params
    const supabase = await createClient()
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser()

    if (authErr || !user) {
      return NextResponse.json({ error: 'Akses Ditolak: Anda belum login.' }, { status: 401 })
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .single()

    // PIC Arsip (aktif/inaktif) dan Superadmin boleh mengedit box operasional
    if (!['pic_aktif', 'pic_inaktif', 'superadmin'].includes(profile?.role || '')) {
      return NextResponse.json(
        { error: 'Akses Ditolak: Hanya PIC Arsip atau Superadmin yang berhak mengedit data Box Arsip.' },
        { status: 403 }
      )
    }

    const body = await request.json()
    const { nomor_boks, status, kapasitas_maks_lembar } = body

    const updatePayload: Record<string, unknown> = {}

    if (nomor_boks !== undefined) {
      const cleanNomor = String(nomor_boks).trim()
      if (!cleanNomor) {
        return NextResponse.json({ error: 'Nomor box tidak boleh kosong.' }, { status: 400 })
      }
      updatePayload.nomor_boks = cleanNomor
    }

    if (status !== undefined) {
      if (!['Aktif', 'Penuh'].includes(status)) {
        return NextResponse.json({ error: 'Status box harus Aktif atau Penuh.' }, { status: 400 })
      }
      updatePayload.status = status
    }

    if (kapasitas_maks_lembar !== undefined) {
      const parsedCap = Number(kapasitas_maks_lembar)
      if (!Number.isFinite(parsedCap) || parsedCap < 1 || parsedCap > 10000) {
        return NextResponse.json({ error: 'Kapasitas maksimal lembar harus antara 1 sampai 10.000.' }, { status: 400 })
      }
      updatePayload.kapasitas_maks_lembar = Math.round(parsedCap)
    }

    if (Object.keys(updatePayload).length === 0) {
      return NextResponse.json({ error: 'Tidak ada perubahan data yang dikirim.' }, { status: 400 })
    }

    const admin = createAdminClient()

    // Update data box
    const { data: updatedBoks, error: updateErr } = await admin
      .from('boks')
      .update(updatePayload)
      .eq('id', id)
      .select()
      .single()

    if (updateErr || !updatedBoks) {
      return NextResponse.json({ error: updateErr?.message || 'Box tidak ditemukan.' }, { status: 500 })
    }

    // Jika nomor_boks diubah, terbitkan QR code baru untuk box
    if (nomor_boks !== undefined) {
      const newQrPath = await generateAndUploadBoksQR(updatedBoks.id, updatedBoks.nomor_boks)
      if (newQrPath) {
        await admin.from('boks').update({ qr_path: newQrPath }).eq('id', updatedBoks.id)
        updatedBoks.qr_path = newQrPath
      }
    }

    // Catat log audit aktivitas
    await admin.from('log_aktivitas').insert({
      user_id: user.id,
      aksi: 'edit_boks',
      keterangan: `Superadmin mengubah box id "${id}" -> ${JSON.stringify(updatePayload)}`,
    })

    return NextResponse.json({
      success: true,
      message: 'Data box berhasil diperbarui.',
      data: updatedBoks,
    })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Terjadi kesalahan sistem'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}

