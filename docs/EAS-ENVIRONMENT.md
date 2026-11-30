# Environment Variables untuk Build EAS — HabitWallet

Variabel `EXPO_PUBLIC_*` di-inline ke dalam bundle JavaScript saat build. Karena itu,
nilainya **harus tersedia di Expo Build**, bukan hanya di file `.env` lokal.

> ⚠️ Jangan pernah memasukkan `GROQ_API_KEY` atau service-role key di sini.
> Keduanya hanya boleh hidup di Supabase Edge Functions / Supabase Secrets.

## 1. Siapkan variabel di Expo Services (preview)

Jalankan di terminal Anda, ganti nilai placeholder dengan nilai dari project Supabase Anda:

```bash
cd D:\code\opencode\HabitWallet

npx eas-cli@latest env:set --name EXPO_PUBLIC_SUPABASE_URL --value https://<project-ref>.supabase.co --environment preview --visibility plaintext

npx eas-cli@latest env:set --name EXPO_PUBLIC_SUPABASE_ANON_KEY --value <anon-key> --environment preview --visibility sensitive
```

`anon key` aman untuk dibaca klien, tetapi gunakan `sensitive` agar tidak tampil di log build.
Jangan gunakan `secret` untuk `EXPO_PUBLIC_*` — nilai secret tidak tersedia saat bundling.

Verifikasi:

```bash
npx eas-cli@latest env:list --environment preview
```

Alternatif lewat dashboard: **expo.dev → project HabitWallet → Project settings → Environment variables**.

## 2. Profil build sudah terhubung ke environment `preview`

`eas.json` memakai:

```json
"preview": {
  "distribution": "internal",
  "environment": "preview",
  "android": { "buildType": "apk" }
}
```

## 3. Build ulang APK

```bash
npx eas-cli@latest build -p android --profile preview
```

Jika variabel belum diset, aplikasi **tidak crash**: ia masuk Mode Tamu (offline-first)
dan fitur online (login, sinkronisasi, AI Quick-Log) menampilkan pesan bahwa Supabase
belum dikonfigurasi.

## 4. Environment lokal (opsional)

File `.env` tetap dipakai untuk `npx expo start` dan sudah masuk `.gitignore`:

```bash
cp .env.example .env.local
# isi EXPO_PUBLIC_SUPABASE_URL dan EXPO_PUBLIC_SUPABASE_ANON_KEY di .env.local
```

Bila sudah menyimpan variabel di Expo Services, tarik ke lokal dengan:

```bash
npx eas-cli@latest env:pull --environment preview
```
