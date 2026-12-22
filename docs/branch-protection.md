# Branch Protection — `main` (WA-Pulse AI)

Tujuan: `main` selalu hijau dan hanya berubah lewat Pull Request. Panduan ini
persis alur `/buildapp`: kerja di `feature/...` → PR → CI hijau → merge
(merge ke main membutuhkan persetujuan pemilik repo).

## Cara GUI (GitHub web)

1. Buka repo → **Settings** → **Branches** → **Add branch protection rule**.
2. Branch name pattern: `main`
3. Centang:
   - **Require a pull request before merging**
   - **Require status checks to pass before merging**
     - Cari dan centang check dari workflow CI: `check`
     - Centang **Require branches to be up to date before merging**
   - **Do not allow bypassing the above settings** (termasuk admin, agar tidak ada jalan pintas)
   - **Block force pushes**
   - **Require linear history** (opsional, disarankan — merge memakai Squash)
4. **Save changes**.

## Cara CLI (gh + API) — setara, untuk dijalankan pemilik repo

```bash
gh api -X PUT repos/{owner}/{repo}/branches/main/protection \
  -F required_status_checks[strict]=true \
  -F 'required_status_checks[contexts][]=check' \
  -F enforce_admins=true \
  -F required_pull_request_reviews[required_approving_review_count]=0 \
  -F restrictions=null \
  -F required_conversation_resolution=true \
  -F allow_force_pushes=false \
  -F allow_deletions=false \
  -F required_linear_history=true
```

Catatan:

- `required_approving_review_count=0` karena repo dikelola satu pemilik;
  hukumannya bukan jumlah review, melainkan: tidak ada push langsung ke
  `main`, CI wajib hijau, dan merge menunggu persetujuan pemilik.
- Setelah aturan aktif, push langsung ke `main` akan ditolak GitHub (403).
  Alur yang sah selalu: `feature/...` → PR → CI hijau → merge oleh pemilik.
- Cabang `staging` (alur /buildapp untuk aplikasi baru) belum dipakai
  WA-Pulse yang sudah live di `main`; bila nanti staging dipisah, terapkan
  aturan yang sama (tanpa status-check wajib bila staging bebas uji).

## Verifikasi cepat

```bash
gh api repos/{owner}/{repo}/branches/main/protection
git push origin HEAD:main   # harus DITOLAK oleh GitHub setelah proteksi aktif
```
