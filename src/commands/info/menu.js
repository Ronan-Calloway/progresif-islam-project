/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

const fs = require("fs/promises");
const cfg = require("../../../config.js");

// Setiap perintah ditulis di barisnya sendiri beserta penjelasan singkat.
// Format item: [perintah, penjelasan]
const CATEGORIES = {
  ai: {
    title: "🤖 MENU AI",
    items: [
      [".mathai <soal / foto>", "selesaikan soal matematika, bisa dari foto"],
      [".ocr", "ambil teks dari gambar (kirim / balas foto)"],
      [".stt", "ubah voice note jadi teks (balas VN, alias .transcribe)"],
      [".tldr", "rangkum obrolan grup terakhir (alias .ringkas)"],
      [".image <deskripsi>", "buat gambar dari teks"],
      [".imagetoskin", "ubah foto jadi skin 64x64"],
      [".groq <tanya>", "ngobrol dengan AI Groq"],
      [".gemini <tanya>", "ngobrol dengan AI Gemini"],
      [".cerebras <tanya>", "ngobrol dengan AI Cerebras"],
      [".openrouter <tanya>", "ngobrol dengan AI OpenRouter"],
      [".soshumai <tanya>", "ngobrol dengan AI Soshumai"],
      [".resetai", "hapus memori percakapan AI di chat ini"],
    ],
  },
  stiker: {
    title: "🎨 STIKER",
    items: [
      [".sticker", "foto / video jadi stiker (alias .s)"],
      [".stickeraudio", "video bersuara jadi stiker bersuara (alias .saudio, GIF ditolak)"],
      [".smeme <atas>|<bawah>", "buat stiker meme dari gambar / stiker"],
      [".qc <teks>", "stiker kutipan chat dengan namamu"],
      [".brat <teks>", "stiker teks gaya brat"],
      [".emojimix <😍+🔥>", "gabungkan dua emoji jadi stiker"],
      [".toimg", "stiker jadi gambar (balas stiker)"],
      [".tomp4", "stiker animasi jadi video (balas stiker)"],
      [".wm <pack> | <author>", "ganti nama pack & author stiker (alias .take)"],
    ],
  },
  foto: {
    title: "🖼️ FOTO & DOKUMEN",
    items: [
      [".bw", "ubah foto jadi hitam putih (alias .grayscale)"],
      [".invert", "balik warna foto (alias .negatif)"],
      [".blur [1-30]", "buat foto jadi buram"],
      [".pixelate [4-64]", "efek mozaik / pixel"],
      [".mirror", "cermin kiri-kanan"],
      [".flip", "balik atas-bawah"],
      [".rotate [derajat]", "putar foto, contoh: .rotate 90"],
      [".circle", "potong foto jadi bulat"],
      [".compress", "kecilkan ukuran foto / video"],
      [".resize <lebar>x<tinggi>", "ubah ukuran gambar"],
      [".crop", "potong gambar sesuai rasio / ukuran"],
      [".img2pdf", "gabungkan satu atau beberapa gambar jadi PDF"],
      [".qr <teks>", "buat kode QR dari teks / link"],
      [".readqr", "baca isi kode QR dari gambar"],
      [".sepia", "efek foto klasik kecokelatan"],
      [".sharpen", "pertajam detail gambar"],
      [".emboss", "efek timbul pada gambar"],
      [".vignette", "gelapkan tepian gambar"],
      [".bright [faktor]", "terangkan pencahayaan gambar"],
      [".dark [faktor]", "gelapkan pencahayaan gambar"],
      [".tint <warna>", "beri warna filter foto"],
      [".border <warna>", "tambah bingkai berwarna di foto"],
      [".wanted [@target]", "poster buronan Wanted dari foto/PP"],
      [".triggered [@target]", "efek meme Triggered dari foto/PP"],
      [".wasted [@target]", "efek GTA Wasted dari foto/PP"],
      [".rip [@target]", "meme batu nisan RIP dari foto/PP"],
      [".sertifikat <nama> | <judul>", "buat sertifikat penghargaan PNG"],
      [".faketweet <nama> | <isi>", "buat gambar tweet palsu"],
    ],
  },
  video: {
    title: "🎬 PENGOLAH VIDEO",
    items: [
      [".togif", "ubah video pendek menjadi GIF berulang"],
      [".reversevid", "putar balik video dari belakang ke depan"],
      [".slowvid", "perlambat gerakan & suara video"],
      [".fastvid", "percepat video 2x"],
      [".mutevid", "hapus suara dari video"],
      [".trimvid <awal> <durasi>", "potong video (contoh: .trimvid 5 10)"],
      [".ssvid [detik]", "ambil foto tangkapan layar dari frame video"],
      [".rotatevid <90|180|270>", "putar orientasi video"],
      [".squarevid", "potong video menjadi rasio persegi 1:1"],
    ],
  },
  audio: {
    title: "🎧 AUDIO & SUARA",
    items: [
      [".tts [kode] <teks>", "ubah teks jadi suara (voice note)"],
      [".tovn", "ubah audio / video jadi voice note"],
      [".toaudio", "ambil audio MP3 dari video"],
      [".bass", "efek bass tebal"],
      [".nightcore", "nada naik + tempo cepat"],
      [".slow", "perlambat audio"],
      [".fast", "percepat audio"],
      [".chipmunk", "suara cempreng ala tupai"],
      [".deep", "suara berat & dalam"],
      [".robot", "suara robot"],
      [".echo", "efek gema"],
      [".reverseaudio", "putar balik audio"],
      [".earrape", "distorsi keras (hati-hati volume)"],
    ],
  },
  unduh: {
    title: "📥 UNDUH SOSMED",
    items: [
      [".mp3 <link>", "unduh audio dari link sosmed"],
      [".mp4 <link>", "unduh video dari link sosmed"],
      [".dl <link> [mp3|mp4]", "unduh otomatis dari platform apa pun"],
      [".tiktok <link>", "unduh dari TikTok (alias .tt)"],
      [".ig <link>", "unduh dari Instagram"],
      [".fb <link>", "unduh dari Facebook"],
      [".x <link>", "unduh dari X / Twitter"],
      [".yt <link>", "unduh dari YouTube (.ytmp3 untuk audio)"],
      [".play <judul>", "cari & putar lagu dari YouTube cukup pakai judul"],
      [".ytsearch <kata>", "cari daftar video YouTube (alias .yts)"],
    ],
  },
  ref: {
    title: "📚 REFERENSI & INFO",
    items: [
      [".wiki <topik>", "ringkasan Wikipedia"],
      [".kbbi <kata>", "arti kata menurut KBBI"],
      [".jurnal <topik>", "cari artikel jurnal ilmiah"],
      [".cuaca <kota>", "cuaca saat ini"],
      [".gempa", "info gempa terbaru dari BMKG"],
      [".kurs <jml> <dari> <ke>", "konversi mata uang, contoh: .kurs 10 usd idr"],
      [".kripto <koin>", "harga kripto + perubahan 24 jam"],
      [".lirik <judul>", "cari lirik lagu"],
      [".anime <judul>", "info anime"],
      [".manga <judul>", "info manga"],
      [".github <user>", "profil GitHub"],
      [".npm <paket>", "info paket npm"],
      [".expand <link pendek>", "lihat tujuan asli link singkat (alias .ceklink)"],
      [".unsur <simbol/nama/no>", "tabel periodik unsur kimia lengkap"],
      [".kamus <kata_en>", "kamus bahasa Inggris + fonetik & contoh"],
      [".negara <nama>", "info ibu kota, populasi, bahasa & mata uang"],
      [".buku <judul>", "cari buku & penulis (Open Library)"],
      [".resep <masakan>", "resep masakan (bahasa Inggris)"],
      [".kucing", "gambar kucing lucu acak"],
      [".anjing", "gambar anjing lucu acak"],
      [".rubah", "gambar rubah acak"],
      [".meme", "meme acak"],
      [".jokes", "jokes bapak-bapak / receh (alias .receh)"],
    ],
  },
  islami: {
    title: "🕌 ISLAMI",
    items: [
      [".quran <surah:ayat>", "ayat Al-Qur'an, contoh: .quran 1:1"],
      [".sholat <kota>", "jadwal sholat hari ini"],
      [".asmaulhusna [no/kata]", "99 nama Allah beserta artinya"],
      [".doa [judul]", "doa harian lengkap dengan arti"],
      [".hijriah [tanggal]", "konversi ke tanggal Hijriah"],
    ],
  },
  dev: {
    title: "🧮 TEKS, HITUNG & DEV TOOLS",
    items: [
      [".translate <kode> <teks>", "terjemahkan teks (alias .tr)"],
      [".calc <ekspresi>", "kalkulator, contoh: .calc (5+3)*2"],
      [".konversi <angka> <dari> <ke>", "ubah satuan suhu, panjang, berat, data, waktu"],
      [".fancy <teks>", "ubah teks jadi berbagai gaya font"],
      [".alay <teks>", "ubah teks jadi gaya alay"],
      [".balikkata <teks>", "balik urutan teks"],
      [".hitungkata <teks>", "hitung kata, karakter & baris"],
      [".morse <teks / kode>", "teks ↔ sandi Morse otomatis"],
      [".base64enc <teks>", "enkode ke Base64"],
      [".base64dec <kode>", "dekode dari Base64"],
      [".hash [algo] <teks>", "hash MD5 / SHA1 / SHA256 / SHA512"],
      [".uuid [jumlah]", "buat UUID acak"],
      [".passgen [panjang]", "buat password acak yang kuat"],
      [".shorturl <url>", "perpendek link"],
      [".dns <domain>", "cek rekaman DNS domain"],
      [".ip <ip / domain>", "cek lokasi & ISP alamat IP"],
      [".rot13 <teks>", "enkode/dekode sandi ROT13"],
      [".caesar <geser> <teks>", "sandi geser Caesar"],
      [".atbash <teks>", "sandi balik alfabet Atbash"],
      [".hexenc <teks>", "ubah teks ke heksadesimal"],
      [".hexdec <hex>", "ubah heksadesimal kembali ke teks"],
      [".binenc <teks>", "ubah teks ke biner (0 & 1)"],
      [".bindec <biner>", "ubah biner kembali ke teks"],
      [".urlenc <teks>", "encode karakter khusus URL"],
      [".urldec <teks>", "decode URL-encoded text"],
      [".upper <teks>", "HURUF BESAR SEMUA"],
      [".lower <teks>", "huruf kecil semua"],
      [".titlecase <teks>", "Huruf Kapital Di Awal Tiap Kata"],
      [".sponge <teks>", "hUrUf BeSaR kEcIl AlA sPoNgEbOb"],
      [".vaporwave <teks>", "ｕｂａｈ　ｔｅｋｓ　ｊａｄｉ　ｌｅｂａｒ"],
      [".upsidedown <teks>", "qǝɹʇǝqɐlᴉʞ (teks terbalik)"],
      [".slug <teks>", "ubah kalimat jadi format-url-slug"],
      [".romawi <angka/romawi>", "konversi angka ↔ huruf Romawi"],
      [".prima <angka>", "cek apakah bilangan prima"],
      [".faktorial <n>", "hitung n! faktorial"],
      [".fpb <a> <b>", "Faktor Persekutuan Terbesar"],
      [".kpk <a> <b>", "Kelipatan Persekutuan Terkecil"],
      [".statistik <angka...>", "hitung rata-rata, median & modus"],
      [".bmi <kg> <cm>", "cek Indeks Massa Tubuh ideal"],
      [".umur <YYYY-MM-DD>", "hitung umur tepat tahun, bulan, hari"],
      [".countdown <YYYY-MM-DD> [acara]", "hitung mundur hari menuju acara"],
      [".zodiak <tgl> <bln>", "cek zodiak dari tanggal lahir"],
      [".weton <YYYY-MM-DD>", "cek hari pasaran Jawa & neptu"],
      [".timezone <zona>", "jam & tanggal di zona waktu dunia"],
      [".jsonformat <json>", "rapikan format JSON (bisa balas pesan)"],
      [".jsonminify <json>", "padatkan JSON jadi satu baris"],
      [".jwtdecode <token>", "lihat isi header & payload JWT"],
      [".regex <pola> | <teks>", "uji pencocokan ekspresi reguler"],
      [".color <#hex>", "pratinjau warna & nilai RGB/HSL"],
      [".lorem [paragraf]", "teks pengisi Lorem Ipsum"],
      [".crontab <ekspresi>", "jelaskan arti jadwal 5 kolom cron"],
      [".httpstatus <kode>", "arti kode status HTTP (404, 502, dll)"],
      [".chmod <oktal>", "ubah izin Linux (contoh: .chmod 755)"],
      [".cidr <ip/prefix>", "kalkulator subnet IPv4"],
      [".whois <domain>", "cek data registrasi & nameserver domain"],
      [".ssl <domain>", "cek status & masa berlaku sertifikat TLS/SSL"],
    ],
  },
  game: {
    title: "🎮 GAME",
    items: [
      [".tebakangka", "tebak angka 1-50, jawab dengan .tebak <angka>"],
      [".tebakkata", "tebak kata dari petunjuk, jawab .jawabkata <kata>"],
      [".susunkata", "susun huruf acak jadi kata, jawab .jawab <kata>"],
      [".caklontong", "tebak-tebakan lucu, jawab .jawab <jawaban>"],
      [".tebakemoji", "tebak arti emoji, jawab .jawab <jawaban>"],
      [".tebakbendera", "tebak negara dari bendera, jawab .jawab <negara>"],
      [".mathrace", "adu cepat hitung, jawab .jawab <angka>"],
      [".ttt @lawan", "Tic-Tac-Toe lawan teman (atau .ttt bot), langkah .ttt <1-9>"],
      [".tebaklagu", "tebak judul dari potongan lirik, jawab .jawab <judul>"],
      [".tebakkimia", "tebak nama unsur kimia, jawab .jawab <unsur>"],
      [".tebakibukota", "tebak ibu kota negara, jawab .jawab <kota>"],
      [".tebaksejarah", "kuis peristiwa/tokoh sejarah, jawab .jawab <jawaban>"],
      [".siapakahaku", "tebak benda dari petunjuk, jawab .jawab <jawaban>"],
      [".asahotak", "soal logika asah otak, jawab .jawab <jawaban>"],
      [".tekateki", "teka-teki seru, jawab .jawab <jawaban>"],
      [".family100", "tebak semua jawaban survei via .jawab <teks>"],
      [".hangman", "tebak kata per huruf (.huruf <a-z> / .jawab <kata>)"],
      [".wordle", "tebak kata 5 huruf 🟩🟨⬛ (.wordle <kata>)"],
      [".bom", "hindari angka bom 1-100 bersama grup (.bom <angka>)"],
      [".skor", "lihat skor game kamu"],
      [".topskor", "papan peringkat skor grup"],
      [".profil", "lihat profil & statistikmu"],
    ],
  },
  fun: {
    title: "🎲 HIBURAN",
    items: [
      [".apakah <pertanyaan>", "kerang ajaib: ya / tidak"],
      [".kapankah <pertanyaan>", "kerang ajaib: kapan"],
      [".bisakah <pertanyaan>", "kerang ajaib: bisa atau tidak"],
      [".siapakah <pertanyaan>", "pilih anggota grup secara acak"],
      [".pilih <a> | <b> | <c>", "bantu memilih salah satu opsi"],
      [".cekkhodam [nama]", "cek khodam (hiburan)"],
      [".cekjodoh <nama1> & <nama2>", "cek kecocokan (hiburan)"],
      [".rate <sesuatu>", "beri nilai 1-100"],
      [".dadu", "lempar dadu"],
      [".koin", "lempar koin"],
      [".suit <batu|gunting|kertas>", "main suit lawan bot"],
      [".truth", "pertanyaan truth"],
      [".dare", "tantangan dare"],
      [".pantun", "pantun acak"],
      [".quotes", "kutipan acak"],
      [".fakta", "fakta unik acak"],
    ],
  },
  ekonomi: {
    title: "🪙 EKONOMI & RPG MINI",
    items: [
      [".daily", "klaim hadiah koin harian"],
      [".weekly", "klaim bonus koin mingguan"],
      [".kerja", "bekerja acak untuk mendapat koin"],
      [".mancing", "memancing ikan untuk dapat koin"],
      [".nambang", "menambang mineral untuk koin"],
      [".berburu", "berburu hadiah koin"],
      [".saldo", "cek koin di dompet & bank"],
      [".nabung <jml|semua>", "simpan koin ke bank"],
      [".tarik <jml|semua>", "ambil koin dari bank"],
      [".transfer @target <jml>", "kirim koin ke anggota lain"],
      [".shop", "lihat barang & alat di toko"],
      [".beli <item>", "beli perlengkapan penambah bonus"],
      [".tas", "lihat daftar barang milikmu"],
      [".slot [taruhan]", "spin mesin slot koin (alias .gacha)"],
      [".topkaya", "peringkat saldo koin tertinggi"],
    ],
  },
  grup: {
    title: "👥 KOMUNITAS GRUP",
    items: [
      [".poll <pertanyaan> | <opsi>...", "buat polling grup"],
      [".vote <nomor>", "ikut memilih di polling aktif"],
      [".hasilpoll", "lihat hasil polling sementara"],
      [".tutupoll", "tutup polling (pembuat / admin / owner)"],
      [".note <judul>", "baca catatan grup"],
      [".listnote", "daftar semua catatan grup"],
      [".addnote <judul> | <isi>", "tambah catatan (admin)"],
      [".delnote <judul>", "hapus catatan (admin)"],
      [".afk [alasan]", "tandai kamu sedang tidak ada"],
      [".remind <waktu> <pesan>", "pengingat, contoh: .remind 10m minum obat (.remind list)"],
      [".ping", "cek respon & uptime bot"],
      [".getpp [@anggota]", "ambil foto profil"],
      [".infogrup", "info nama, anggota & deskripsi grup"],
      [".saran <pesan>", "kirim saran ke owner (privat)"],
      [".lapor <pesan>", "laporkan masalah ke owner (privat)"],
      [".verifstatus", "cek status verifikasi join (di DM bot)"],
      [".xp", "kartu level & XP keaktifan chat (alias .level / .rank)"],
      [".topxp", "peringkat anggota teraktif berdasarkan XP"],
      [".menfess <nomor> | <pesan>", "kirim pesan rahasia anonim (balas: .balasmenfess)"],
      [".rvo", "buka foto/video/VN sekali lihat (balas pesan ViewOnce, atau .rvo dm)"],
      [".toviewonce", "kirim ulang media menjadi pesan sekali lihat (alias .tovo)"],
      [".toptv", "ubah video menjadi pesan Video Note bulat"],
      [".fakequote @target | <palsu> | <balas>", "balas pesan dengan kutipan teks palsu"],
      [".editpesan <awal> | <akhir>", "kirim pesan lalu edit otomatis di chat"],
    ],
  },
  admin: {
    title: "🛡️ ADMIN & MODERASI",
    items: [
      [".open", "buka grup untuk semua anggota"],
      [".close", "tutup grup: hanya admin yang bisa chat"],
      [".warn @anggota [alasan]", "beri peringatan"],
      [".warnings @anggota", "cek jumlah peringatan"],
      [".kick @anggota [alasan]", "keluarkan anggota"],
      [".ban @anggota [alasan]", "blokir & keluarkan anggota"],
      [".unban @anggota", "cabut blokir anggota"],
      [".promote @anggota", "jadikan admin grup"],
      [".demote @anggota", "copot admin grup (hanya owner)"],
      [".tagall [pesan]", "sebut semua anggota"],
      [".hidetag <pesan>", "kirim pesan dengan semua anggota ter-tag diam-diam"],
      [".linkgrup", "ambil link undangan grup"],
      [".revoke", "reset link undangan grup"],
      [".setname <nama>", "ubah nama grup"],
      [".setdesc <deskripsi>", "ubah deskripsi grup"],
      [".del", "hapus pesan yang dibalas (pesan bot / anggota)"],
      [".ghost [on|off]", "anti-delete pesan terhapus dari RAM + log (.antidelete)"],
      [".ghostlog", "lihat riwayat pesan yang baru dihapus di chat"],
      [".daftaradmin [alasan]", "daftar jadi admin bot (kirim di DM bot)"],
      [".adminmenu", "menu khusus admin bot (di DM bot)"],
    ],
  },
  owner: {
    title: "👑 OWNER (DM BOT)",
    items: [
      [".addgroup <link>", "daftarkan grup untuk dipantau"],
      [".delgroup <nomor>", "hapus grup dari daftar"],
      [".listgroup", "daftar grup terdaftar"],
      [".testgroup <nomor>", "uji akses bot ke grup"],
      [".pending", "daftar verifikasi yang menunggu"],
      [".review <id>", "lihat jawaban verifikasi"],
      [".approve <id>", "setujui calon anggota"],
      [".reject <id>", "tolak calon anggota"],
      [".cancel <id>", "batalkan sesi verifikasi"],
      [".banlist <nomor>", "lihat daftar ban sebuah grup"],
      [".pendingadmin", "daftar pendaftaran admin bot"],
      [".approveadmin <id>", "setujui pendaftar admin bot"],
      [".rejectadmin <id>", "tolak pendaftar admin bot"],
      [".listadmin", "daftar admin bot aktif"],
      [".deladmin <nomor>", "cabut status admin bot"],
      [".broadcast <pesan>", "kirim pesan ke semua grup terdaftar"],
      [".status", "status & ringkasan bot"],
      [".pause", "jeda pemantauan verifikasi"],
      [".resume", "lanjutkan pemantauan verifikasi"],
      [".ollama", "kontrol AI lokal Ollama"],
      [".backup", "kirim salinan data.json terbaru ke DM owner"],
    ],
  },
  info: {
    title: "ℹ️ INFO BOT",
    items: [
      ["!about", "tentang bot ini"],
      [".serverinfo", "status server bot"],
      [".menu [kategori]", "tampilkan menu ini"],
    ],
  },
};

const ALL_KEYS = [
  "ai", "stiker", "foto", "video", "audio", "unduh", "ref", "islami",
  "dev", "game", "ekonomi", "fun", "grup", "admin", "owner", "info",
];

// Filter `.menu <kategori>`; satu kata bisa membuka beberapa seksi sekaligus.
const CATEGORY_GROUPS = {
  ai: ["ai"],
  stiker: ["stiker"],
  sticker: ["stiker"],
  foto: ["foto"],
  gambar: ["foto"],
  video: ["video"],
  audio: ["audio"],
  suara: ["audio"],
  unduh: ["unduh"],
  download: ["unduh"],
  dl: ["unduh"],
  media: ["stiker", "foto", "video", "audio", "unduh"],
  utilitas: ["stiker", "foto", "video", "audio", "unduh"],
  ref: ["ref", "islami"],
  referensi: ["ref", "islami"],
  info: ["info"],
  islami: ["islami"],
  dev: ["dev"],
  tools: ["dev"],
  util: ["dev"],
  game: ["game"],
  ekonomi: ["ekonomi"],
  rpg: ["ekonomi"],
  fun: ["fun"],
  hiburan: ["fun"],
  grup: ["grup"],
  komunitas: ["grup"],
  admin: ["admin"],
  mod: ["admin"],
  moderasi: ["admin"],
  owner: ["owner"],
};

function renderCategory(key) {
  const { title, items } = CATEGORIES[key];
  const lines = items.map(([cmd, desc], index) => {
    const last = index === items.length - 1;
    return `│  ${last ? "└─" : "├─"} *${cmd}*\n│  ${last ? "   " : "│  "}  ↳ _${desc}_`;
  });
  return `┌─ ${title}\n${lines.join("\n")}`;
}

const MENU_SECTIONS = Object.fromEntries(ALL_KEYS.map((key) => [key, renderCategory(key)]));

const MENU_HEADER =
  "✦ 〔 RONAN CALLOWAY BOT 〕\n" +
  "_Verifikasi · Moderasi · AI · Utilitas_\n\n" +
  "Tanda *< >* = isi sendiri, *[ ]* = boleh dikosongkan.\n" +
  "Banyak perintah bekerja dengan *membalas* pesan / media yang dimaksud.\n";

const MENU_FOOTER =
  "\n\n_Ingin satu bagian saja? Ketik .menu <ai | stiker | foto | video | audio | unduh | ref | islami | dev | game | ekonomi | fun | grup | admin | owner>_";

const MENU_TEXT =
  MENU_HEADER + "\n" + ALL_KEYS.map((key) => MENU_SECTIONS[key]).join("\n│\n") + MENU_FOOTER;

async function sendMenu(sock, chatJid, categoryArg = "") {
  const groupKeys = CATEGORY_GROUPS[String(categoryArg || "").trim().toLowerCase()];
  if (groupKeys) {
    await sock.sendMessage(chatJid, {
      text: `✦ 〔 MENU ${String(categoryArg).trim().toUpperCase()} 〕\n\n${groupKeys.map((key) => MENU_SECTIONS[key]).join("\n│\n")}\n\n_Semua menu: ketik .menu_`,
    });
    return;
  }

  let image;
  try {
    image = await fs.readFile(cfg.MENU_IMAGE_PATH);
  } catch (error) {
    console.error(`[MENU] Gagal membaca gambar ${cfg.MENU_IMAGE_PATH}: ${error?.message || error}`);
    await sock.sendMessage(chatJid, { text: MENU_TEXT });
    return;
  }

  await sock.sendMessage(chatJid, {
    image,
    caption: "✦ 〔 RONAN CALLOWAY BOT 〕",
  });
  await sock.sendMessage(chatJid, { text: MENU_TEXT });
}

module.exports = {
  MENU_SECTIONS,
  MENU_TEXT,
  sendMenu,
};
