import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  catatLogAktivitas,
  kirimNotifikasiKeUser,
  kirimNotifikasiKePeran,
} from '@/lib/server-dokumen'
import { alokasiBoks, lepaskanReservasiKedaluwarsa } from '@/lib/server-boks'
import { panggilGoBackend } from '@/lib/go-backend'

export const dynamic = 'force-dynamic'

/**
 * Handler Cron Harian untuk Siklus Hidup Dokumen:
 * 1. Peringatan Kedaluwarsa H-90, H-30, H-7 ke pemilik dan PIC Arsip.
 * 2. Pemindahan otomatis dokumen kedaluwarsa ke Inaktif (arsip-inaktif bucket, lokasi Gudang Inaktif).
 *
 * Mendukung pemanggilan terjadwal (Vercel Cron / pg_cron) maupun pemicu manual untuk pengujian.
 */
async function runKadaluarsaCron(request: NextRequest) {
  try {
    const admin = createAdminClient()

    // 1. Otorisasi Pemicu:
    // Boleh dijalankan jika memiliki secret key, ATAU dipicu oleh pengguna login dengan peran Admin / PIC Arsip.
    // Secret hanya lewat header Authorization (Vercel Cron mengirimnya otomatis).
    // Tanpa CRON_SECRET di environment, jalur secret dinonaktifkan (tidak ada nilai bawaan).
    const cronSecret = process.env.CRON_SECRET
    const authHeader = request.headers.get('authorization')
    const isSecretAuthorized =
      !!cronSecret && authHeader === `Bearer ${cronSecret}`

    if (!isSecretAuthorized) {
      // Cek apakah dipicu oleh sesi login admin / pic_arsip
      try {
        const supabase = await createClient()
        const {
          data: { user },
        } = await supabase.auth.getUser()
        if (user) {
          const { data: profile } = await supabase
            .from('profiles')
            .select('role')
            .eq('id', user.id)
            .single()
          if (!profile || (profile.role !== 'superadmin' && profile.role !== 'pic_inaktif')) {
            return NextResponse.json(
              { error: 'Akses Ditolak: Hanya Superadmin atau PIC Arsip Inaktif yang dapat memicu cron manual.' },
              { status: 403 }
            )
          }
        } else {
          return NextResponse.json(
            { error: 'Akses Ditolak: Kunci cron tidak valid atau Anda belum login.' },
            { status: 401 }
          )
        }
      } catch (authErr) {
        return NextResponse.json(
          { error: 'Akses Ditolak: Otorisasi cron gagal.' },
          { status: 401 }
        )
      }
    }

    // Opsional: delegasikan ke worker `backend-go` jika `GO_BACKEND_URL` aktif & terjangkau.
    const goRes = await panggilGoBackend('/api/v1/cron/kadaluarsa', {
      method: 'POST',
      headers: {
        ...(cronSecret ? { Authorization: `Bearer ${cronSecret}` } : {}),
        ...(authHeader && !cronSecret ? { Authorization: authHeader } : {}),
      },
      timeoutMs: 8000,
    })
    if (goRes && goRes.ok) {
      const goData = await goRes.json().catch(() => ({}))
      return NextResponse.json(goData, {
        headers: { 'x-archiva-worker': 'backend-go' },
      })
    }

    const today = new Date()
    const todayStr = today.toISOString().slice(0, 10) // YYYY-MM-DD

    // =========================================================================
    // TUGAS 0: LEPAS RESERVASI BOKS DRAFT KEDALUWARSA (Rekaman 1 poin 2)
    // Reservasi rencana boks dokumen Draft • Menunggu Hardcopy yang lewat
    // RESERVASI_DRAFT_HARI dilepas agar tidak memakan kapasitas selamanya.
    // Dokumennya tidak dihapus/diubah statusnya.
    // =========================================================================
    let hasilReservasi: Awaited<ReturnType<typeof lepaskanReservasiKedaluwarsa>> = {
      dilepas: 0,
      dokumenTerdampak: [],
    }
    try {
      hasilReservasi = await lepaskanReservasiKedaluwarsa()
      if (hasilReservasi.dilepas > 0) {
        console.info(
          `Reservasi boks draft kedaluwarsa dilepas: ${hasilReservasi.dilepas} relasi, ` +
            `${hasilReservasi.dokumenTerdampak.length} dokumen.`
        )
      }
    } catch (reservasiErr) {
      console.error('Gagal melepas reservasi boks kedaluwarsa:', reservasiErr)
    }

    // =========================================================================
    // TUGAS 1: PERINGATAN KEDALUWARSA H-90, H-30, H-7 (Blueprint 3.8 & Tabel 10)
    // =========================================================================
    const { data: activeDocs, error: actError } = await admin
      .from('dokumen')
      .select('id, kode_arsip, judul, tanggal_kadaluarsa, pemilik_id')
      .eq('status', 'aktif')
      .not('tanggal_kadaluarsa', 'is', null)

    const warningsSent: Array<{ kode_arsip: string; sisa_hari: number; threshold: string }> = []

    if (!actError && activeDocs) {
      for (const doc of activeDocs) {
        if (!doc.tanggal_kadaluarsa) continue

        const expDate = new Date(doc.tanggal_kadaluarsa)
        const diffMs = expDate.getTime() - today.getTime()
        const sisaHari = Math.ceil(diffMs / (1000 * 60 * 60 * 24))

        // Cek threshold H-90, H-30, H-7
        let thresholdLabel: string | null = null
        if (sisaHari === 90 || (sisaHari <= 90 && sisaHari > 85)) {
          thresholdLabel = 'H-90'
        } else if (sisaHari === 30 || (sisaHari <= 30 && sisaHari > 25)) {
          thresholdLabel = 'H-30'
        } else if (sisaHari === 7 || (sisaHari <= 7 && sisaHari > 0)) {
          thresholdLabel = 'H-7'
        }

        if (thresholdLabel) {
          // Idempotensi: Cek apakah notifikasi threshold ini sudah dikirim dalam 24 jam terakhir
          const sinceYesterday = new Date(Date.now() - 24 * 3600 * 1000).toISOString()
          const { data: existingNotif } = await admin
            .from('notifikasi')
            .select('id')
            .eq('dokumen_id', doc.id)
            .ilike('judul', `%${thresholdLabel}%`)
            .gte('created_at', sinceYesterday)
            .limit(1)

          if (!existingNotif || existingNotif.length === 0) {
            const judulNotif = `Peringatan Kedaluwarsa (${thresholdLabel})`
            const isiNotif = `Dokumen "${doc.judul}" (${doc.kode_arsip}) akan berakhir masa aktifnya dalam ${sisaHari} hari lagi (tanggal ${doc.tanggal_kadaluarsa}).`

            // Kirim ke pemilik dokumen
            if (doc.pemilik_id) {
              await kirimNotifikasiKeUser({
                userId: doc.pemilik_id,
                judul: judulNotif,
                isi: isiNotif,
                dokumenId: doc.id,
              })
            }

            // Kirim ke seluruh PIC Arsip Aktif & Inaktif
            await kirimNotifikasiKePeran({
              roles: ['pic_aktif', 'pic_inaktif'],
              judul: judulNotif,
              isi: isiNotif,
              dokumenId: doc.id,
            })

            warningsSent.push({
              kode_arsip: doc.kode_arsip,
              sisa_hari: sisaHari,
              threshold: thresholdLabel,
            })
          }
        }
      }
    }

    // =========================================================================
    // TUGAS 2: PEMINDAHAN DOKUMEN KEDALUWARSA KE INAKTIF (Blueprint 3.4 & 8.2)
    // =========================================================================
    // Ambil akun PIC Arsip Inaktif untuk pemegang dokumen inaktif baru
    const { data: picInaktifUser } = await admin
      .from('profiles')
      .select('id, nama_lengkap, email')
      .eq('role', 'pic_inaktif')
      .limit(1)
      .maybeSingle()

    // Ambil Master Lokasi Rak Inaktif (Rak Inaktif 01 di Gudang Inaktif)
    const { data: rakInaktif } = await admin
      .from('lokasi')
      .select('id, nama, tingkat, parent_id')
      .eq('tingkat', 'Rak')
      .ilike('nama', '%Inaktif%')
      .limit(1)
      .maybeSingle()

    // Dokumen aktif yang tanggal kedaluwarsanya sudah lewat (<= hari ini)
    const { data: expiredDocs, error: expError } = await admin
      .from('dokumen')
      .select('id, kode_arsip, judul, file_path, bucket, tanggal_kadaluarsa, pemilik_id, jumlah_halaman, boks_id')
      .eq('status', 'aktif')
      .lte('tanggal_kadaluarsa', todayStr)

    if (expError) {
      console.error('Error query dokumen kedaluwarsa:', expError)
      return NextResponse.json({ error: expError.message }, { status: 500 })
    }

    // Ambil daftar dokumen_id yang sedang dalam proses Transfer Dokumen (Menunggu konfirmasi)
    // agar proses cron bersifat IDEMPOTENT dan tidak memproses ulang dokumen yang sedang ditransfer manual.
    const { data: pendingTransfers } = await admin
      .from('serah_terima')
      .select('dokumen_id')
      .ilike('keterangan', '%TRANSFER_INAKTIF%')
      .eq('status_serah', 'Menunggu konfirmasi')

    const pendingDocIdSet = new Set((pendingTransfers || []).map((t) => t.dokumen_id))

    const movedDocs: string[] = []

    if (expiredDocs && expiredDocs.length > 0) {
      for (const doc of expiredDocs) {
        // IDEMPOTENSI: Lewati dokumen yang sedang berada dalam antrean transfer arsip belum terverifikasi
        if (pendingDocIdSet.has(doc.id)) {
          continue
        }

        try {
          const currentBucket = doc.bucket || 'arsip-aktif'

          // 2.1 Salin berkas utama dari arsip-aktif ke arsip-inaktif
          if (doc.file_path && currentBucket !== 'arsip-inaktif') {
            const { data: fileData, error: dlError } = await admin.storage
              .from(currentBucket)
              .download(doc.file_path)

            if (!dlError && fileData) {
              const fileBuffer = Buffer.from(await fileData.arrayBuffer())

              // Unggah ke bucket arsip-inaktif
              const { error: upError } = await admin.storage
                .from('arsip-inaktif')
                .upload(doc.file_path, fileBuffer, {
                  contentType: fileData.type || 'application/pdf',
                  upsert: true,
                })

              // Verifikasi salinan ada di arsip-inaktif sebelum menghapus dari aktif
              if (!upError) {
                await admin.storage.from(currentBucket).remove([doc.file_path])
              } else {
                console.error(`Gagal menyalin file ${doc.kode_arsip} ke arsip-inaktif:`, upError)
              }
            }
          }

          // 2.2 Salin lampiran dokumen (jika ada) ke arsip-inaktif
          const { data: lamps } = await admin
            .from('lampiran')
            .select('id, file_path')
            .eq('dokumen_id', doc.id)

          if (lamps && lamps.length > 0) {
            for (const lamp of lamps) {
              if (lamp.file_path) {
                const { data: lampData } = await admin.storage
                  .from(currentBucket)
                  .download(lamp.file_path)

                if (lampData) {
                  const lampBuffer = Buffer.from(await lampData.arrayBuffer())
                  const { error: lampUpErr } = await admin.storage
                    .from('arsip-inaktif')
                    .upload(lamp.file_path, lampBuffer, {
                      contentType: lampData.type || 'application/octet-stream',
                      upsert: true,
                    })

                  if (!lampUpErr) {
                    await admin.storage.from(currentBucket).remove([lamp.file_path])
                  }
                }
              }
            }
          }

          // 2.3 Alokasi Box di Rak Inaktif 01 (M9 — Multi-Box)
          let inaktifBoksId = doc.boks_id
          let detailAlokasiInaktif: any[] = []
          let lokasiInaktifStr = 'Gudang Inaktif > Ruang Arsip Inaktif > Rak Inaktif 01'
          if (rakInaktif) {
            try {
              const inaktifBoks = await alokasiBoks(doc.jumlah_halaman || 1, rakInaktif.id, {
                dokumenId: doc.id,
                jenisAlokasi: 'fisik',
              })
              if (inaktifBoks) {
                inaktifBoksId = inaktifBoks.id
                detailAlokasiInaktif = inaktifBoks.detailAlokasi || []
              }
            } catch (boksErr) {
              console.warn(`Gagal alokasi box inaktif untuk ${doc.kode_arsip}:`, boksErr)
            }
          }

          // 2.4 Perbarui status dokumen: inaktif, bucket arsip-inaktif, pemegang ke PIC Arsip Inaktif, lokasi Gudang Inaktif
          const { error: updateError } = await admin
            .from('dokumen')
            .update({
              status: 'inaktif',
              bucket: 'arsip-inaktif',
              pemegang_saat_ini: picInaktifUser?.id || doc.pemilik_id,
              boks_id: inaktifBoksId,
              lokasi_saat_ini: lokasiInaktifStr,
              updated_at: new Date().toISOString(),
            })
            .eq('id', doc.id)

          if (updateError) {
            console.error(`Gagal update status dokumen ${doc.kode_arsip}:`, updateError)
            continue
          }

          // 2.4.1 Relasi multi-box inaktif sudah ditulis atomik oleh
          // alokasiBoks (dokumenId di atas); tidak ditulis ulang di sini.
          void detailAlokasiInaktif

          // 2.5 Catat ke log_aktivitas
          await catatLogAktivitas({
            dokumen_id: doc.id,
            aksi: 'pindah_inaktif',
            keterangan: `Dokumen otomatis dialihkan ke status Inaktif, dipindahkan ke bucket arsip-inaktif (Gudang Inaktif), dan pemegang fisik beralih ke PIC Arsip Inaktif karena masa retensi aktif telah berakhir pada ${doc.tanggal_kadaluarsa}.`,
          })

          // 2.6 Kirim notifikasi ke pemilik
          if (doc.pemilik_id) {
            await kirimNotifikasiKeUser({
              userId: doc.pemilik_id,
              judul: 'Dokumen Berpindah ke Inaktif',
              isi: `Masa aktif 3 tahun dokumen "${doc.judul}" (${doc.kode_arsip}) telah berakhir pada ${doc.tanggal_kadaluarsa}. Berkas fisik telah dipindahkan ke Gudang Inaktif.`,
              dokumenId: doc.id,
            })
          }

          // 2.7 Kirim notifikasi ke seluruh PIC Arsip Aktif dan PIC Arsip Inaktif (Blueprint 3.8 poin 6 & Tabel 10 nomor 9)
          await kirimNotifikasiKePeran({
            roles: ['pic_aktif', 'pic_inaktif'],
            judul: 'Dokumen Masuk Gudang Inaktif',
            isi: `Dokumen "${doc.judul}" (${doc.kode_arsip}) telah otomatis beralih ke status Inaktif dan tersimpan di Gudang Inaktif.`,
            dokumenId: doc.id,
          })

          movedDocs.push(doc.kode_arsip)
        } catch (itemErr) {
          console.error(`Error memproses dokumen ${doc.kode_arsip}:`, itemErr)
        }
      }
    }

    return NextResponse.json({
      success: true,
      timestamp: new Date().toISOString(),
      tanggal_pemrosesan: todayStr,
      hasil_perpindahan: {
        total_kedaluwarsa_ditemukan: expiredDocs ? expiredDocs.length : 0,
        total_berhasil_dipindahkan: movedDocs.length,
        daftar_dokumen_inaktif: movedDocs,
      },
      hasil_reservasi_boks: {
        total_reservasi_dilepas: hasilReservasi.dilepas,
        total_dokumen_terdampak: hasilReservasi.dokumenTerdampak.length,
        dilewati_pra_migrasi_m17: Boolean(hasilReservasi.dilewatiPraMigrasi),
      },
      hasil_peringatan: {
        total_peringatan_terkirim: warningsSent.length,
        rincian: warningsSent,
      },
    })
  } catch (err: unknown) {
    console.error('Error cron kadaluarsa:', err)
    const msg = err instanceof Error ? err.message : 'Terjadi kesalahan sistem'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}

/**
 * Handler cron harian: migrasi dokumen kadaluarsa ke inaktif dan peringatan H-90/H-30/H-7
 */
export async function GET(request: NextRequest) {
  return runKadaluarsaCron(request)
}

export async function POST(request: NextRequest) {
  return runKadaluarsaCron(request)
}

