/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

const TEBAK_LAGU_BANK = [
  { lyric: "Bintang kecil di langit yang tinggi, amat banyak menghias angkasa...", answer: "bintang kecil", aliases: [] },
  { lyric: "Pelangi-pelangi alangkah indahmu, merah kuning hijau di langit yang biru...", answer: "pelangi", aliases: ["pelangi pelangi"] },
  { lyric: "Satu-satu aku sayang ibu, dua-dua juga sayang ayah...", answer: "sayang semuanya", aliases: ["satu satu aku sayang ibu"] },
  { lyric: "Balonku ada lima, rupa-rupa warnanya, hijau kuning kelabu...", answer: "balonku", aliases: ["balonku ada lima"] },
  { lyric: "Indonesia tanah airku, tanah tumpah darahku...", answer: "indonesia raya", aliases: [] },
  { lyric: "Tanah airku tidak kulupakan, kan terkenang selama hidupku...", answer: "tanah airku", aliases: [] },
  { lyric: "Rayuan pulau kelapa, melambai-lambai nyiur di pantai...", answer: "rayuan pulau kelapa", aliases: [] },
];

const TEBAK_KIMIA_BANK = [
  { clue: "Lambang unsur: *Au* (logam mulia kuning)", answer: "emas", aliases: ["aurum", "gold"] },
  { clue: "Lambang unsur: *Ag* (logam konduktor tinggi)", answer: "perak", aliases: ["argentum", "silver"] },
  { clue: "Lambang unsur: *Fe* (komponen utama baja & hemoglobin)", answer: "besi", aliases: ["ferrum", "iron"] },
  { clue: "Lambang unsur: *O* (gas penunjang pernapasan)", answer: "oksigen", aliases: ["oxygen"] },
  { clue: "Lambang unsur: *H* (unsur paling ringan di alam semesta)", answer: "hidrogen", aliases: ["hydrogen"] },
  { clue: "Lambang unsur: *Na* (pembentuk garam dapur bersama Cl)", answer: "natrium", aliases: ["sodium"] },
  { clue: "Lambang unsur: *C* (dasar senyawa organik & intan)", answer: "karbon", aliases: ["carbon"] },
  { clue: "Lambang unsur: *Hg* (logam cair pada suhu ruang)", answer: "raksa", aliases: ["merkuri", "hydrargyrum", "mercury"] },
];

const TEBAK_IBUKOTA_BANK = [
  { country: "Jepang", answer: "tokyo", aliases: [] },
  { country: "Mesir", answer: "kairo", aliases: ["cairo"] },
  { country: "Turki", answer: "ankara", aliases: [] },
  { country: "Australia", answer: "canberra", aliases: [] },
  { country: "Kanada", answer: "ottawa", aliases: [] },
  { country: "Korea Selatan", answer: "seoul", aliases: [] },
  { country: "Thailand", answer: "bangkok", aliases: ["krung thep"] },
  { country: "Jerman", answer: "berlin", aliases: [] },
  { country: "Brasil", answer: "brasilia", aliases: [] },
  { country: "Arab Saudi", answer: "riyadh", aliases: [] },
];

const TEBAK_SEJARAH_BANK = [
  { clue: "Kerajaan maritim bercorak Buddha terbesar di Nusantara yang berpusat di Sumatra", answer: "sriwijaya", aliases: [] },
  { clue: "Nama sumpah yang diucapkan Mahapatih Gajah Mada untuk menyatukan Nusantara", answer: "sumpah palapa", aliases: ["palapa"] },
  { clue: "Kota tempat naskah Proklamasi Kemerdekaan Indonesia dibacakan 17 Agustus 1945", answer: "jakarta", aliases: ["batavia"] },
  { clue: "Konferensi internasional tahun 1955 di Indonesia yang melahirkan Dasasila Bandung", answer: "konferensi asia afrika", aliases: ["kaa"] },
  { clue: "Ilmuwan Muslim penulis Al-Qanun fi al-Tibb yang dikenal sebagai Ibnu Sina", answer: "ibnu sina", aliases: ["avicenna"] },
  { clue: "Matematikawan Muslim penemu istilah aljabar (Kitab al-Jabr)", answer: "al khawarizmi", aliases: ["alkhawarizmi", "khawarizmi"] },
];

const SIAPAKAH_AKU_BANK = [
  { clue: "Aku punya gigi banyak tapi tidak pernah bisa menggigit.", answer: "sisir", aliases: [] },
  { clue: "Semakin banyak aku mengambil, semakin besar aku tinggalkan.", answer: "langkah kaki", aliases: ["jejak kaki", "langkah"] },
  { clue: "Aku penuh lubang namun tetap bisa menampung air.", answer: "spons", aliases: ["busa"] },
  { clue: "Aku hanya memiliki satu mata tetapi tidak bisa melihat.", answer: "jarum", aliases: [] },
  { clue: "Aku naik tapi tidak pernah turun.", answer: "umur", aliases: ["usia"] },
  { clue: "Aku berbicara tanpa mulut dan mendengar tanpa telinga.", answer: "gema", aliases: ["echo"] },
];

const ASAH_OTAK_BANK = [
  { question: "Jika butuh 5 menit untuk merebus 1 butir telur, berapa menit untuk merebus 5 butir telur bersamaan?", answer: "5 menit", aliases: ["5", "lima menit"] },
  { question: "Bulan apa yang memiliki 28 hari?", answer: "semua bulan", aliases: ["semua", "setiap bulan", "12 bulan"] },
  { question: "Seorang ayah punya 4 anak: April, Mei, Juni. Siapa nama anak keempat?", answer: "tanya", aliases: ["tidak tahu"] },
  { question: "Kalau ada bus berangkat dengan 10 penumpang, turun 3, naik 2, lalu siapa nama sopirnya? (Hint: kamu menyetir bus itu)", answer: "saya", aliases: ["aku", "kamu"] },
  { question: "Benda apa yang jika dipecahkan baru bisa dipakai?", answer: "telur", aliases: ["celengan"] },
];

const TEKA_TEKI_BANK = [
  { question: "Kecil di awal, hilang di tengah, muncul di akhir. Apakah itu?", answer: "huruf l", aliases: ["l"] },
  { question: "Rumah apa yang paling kecil di dunia?", answer: "rumah siput", aliases: ["cangkang siput", "keong"] },
  { question: "Ada kepala, ada leher, tapi tidak punya tangan atau kaki.", answer: "botol", aliases: [] },
  { question: "Selalu datang tapi tidak pernah tiba hari ini?", answer: "hari esok", aliases: ["besok"] },
  { question: "Masuk hijau, keluar merah, apakah itu?", answer: "daun sirih", aliases: ["sirih"] },
];

const FAMILY100_BANK = [
  {
    question: "Hal yang biasa dibawa saat pergi piknik?",
    answers: ["makanan", "minuman", "tikar", "kamera", "topi"],
  },
  {
    question: "Alasan orang datang terlambat ke acara?",
    answers: ["macet", "bangun kesiangan", "hujan", "ban bocor", "lupa"],
  },
  {
    question: "Barang yang sering hilang atau lupa ditaruh?",
    answers: ["kunci", "dompet", "hp", "pulpen", "kacamata"],
  },
  {
    question: "Minuman yang sering dipesan di warung atau kafe?",
    answers: ["kopi", "teh", "jus", "air mineral", "cokelat"],
  },
];

const WORDLE_WORDS = [
  "akhlak", "pintu", "kunci", "cerah", "hujan", "senja", "bulan", "karya",
  "ilmu", "kabar", "surat", "pesan", "waktu", "ruang", "suara", "warna",
  "damai", "cinta", "mimpi", "jiwa", "tanah", "angin", "api", "ombak",
].filter((w) => w.length === 5);

const HANGMAN_WORDS = [
  { word: "komunitas", hint: "Sekumpulan orang dengan minat bersama" },
  { word: "algoritma", hint: "Urutan langkah logis menyelesaikan masalah" },
  { word: "perpustakaan", hint: "Gudang buku dan pengetahuan" },
  { word: "astronomi", hint: "Ilmu tentang benda-benda langit" },
  { word: "kebebasan", hint: "Hak dasar dalam perangkat lunak bebas" },
  { word: "nusantara", hint: "Sebutan kepulauan Indonesia" },
];

module.exports = {
  ASAH_OTAK_BANK,
  FAMILY100_BANK,
  HANGMAN_WORDS,
  SIAPAKAH_AKU_BANK,
  TEKA_TEKI_BANK,
  TEBAK_IBUKOTA_BANK,
  TEBAK_KIMIA_BANK,
  TEBAK_LAGU_BANK,
  TEBAK_SEJARAH_BANK,
  WORDLE_WORDS,
};
