/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

const SUSUN_KATA_BANK = [
  { word: "komputer", hint: "Perangkat elektronik pengolah data" },
  { word: "perpustakaan", hint: "Tempat menyimpan dan meminjam buku" },
  { word: "matahari", hint: "Pusat tata surya kita" },
  { word: "pesawat", hint: "Transportasi udara" },
  { word: "pelangi", hint: "Lengkung warna-warni setelah hujan" },
  { word: "sejarah", hint: "Ilmu tentang peristiwa masa lampau" },
  { word: "aljabar", hint: "Cabang matematika yang memakai simbol dan huruf" },
  { word: "internet", hint: "Jaringan komunikasi global" },
  { word: "samudra", hint: "Lautan yang sangat luas" },
  { word: "museum", hint: "Tempat menyimpan benda bersejarah" },
];

const CAK_LONTONG_BANK = [
  {
    question: "Burung apa yang suka menolak?",
    answer: "burung gak",
    desc: "Burung gagak kalau disingkat... burung gak!",
  },
  {
    question: "Pintu yang didorong 10 orang pun tidak akan terbuka?",
    answer: "pintu bertuliskan tarik",
    desc: "Kalau tulisannya TARIK ya jangan didorong.",
  },
  {
    question: "Hewan apa yang selalu diam di sudut ruangan?",
    answer: "semut",
    desc: "Semut-semut apa yang diam? Ya semut aja diem di pojokan.",
  },
  {
    question: "Bola apa yang mirip kotak?",
    answer: "bola tahu",
    desc: "Bukan bola beneran, tahu bulat juga kadang penyok jadi kotak.",
  },
  {
    question: "Sayur apa yang paling dingin?",
    answer: "kembang es",
    desc: "Kan mirip kembang kol, tapi yang ini dingin.",
  },
  {
    question: "Kalau tidur dia berdiri, kalau berdiri dia tidur?",
    answer: "telapak kaki",
    desc: "Pas kita tidur telapak kaki tegak, pas berdiri dia telentang di lantai.",
  },
];

const TEBAK_EMOJI_BANK = [
  { clue: "🦁 👑", answer: "raja singa", aliases: ["lion king", "the lion king"], hint: "Film animasi / julukan penguasa hutan" },
  { clue: "🕷️ 🧑", answer: "spiderman", aliases: ["spider-man", "manusia laba-laba"], hint: "Pahlawan super berjaring" },
  { clue: "🍚 🔥", answer: "nasi goreng", aliases: ["nasgor"], hint: "Kuliner khas Indonesia" },
  { clue: "🍦 🍌", answer: "banana split", aliases: ["es krim pisang"], hint: "Hidangan penutup manis" },
  { clue: "🌧️ 🌈", answer: "pelangi", aliases: ["rainbow"], hint: "Muncul setelah hujan reda" },
  { clue: "📚 🏫", answer: "sekolah", aliases: ["belajar"], hint: "Tempat menimba ilmu" },
  { clue: "🌙 ⭐", answer: "malam", aliases: ["bulan bintang"], hint: "Waktu saat matahari terbenam" },
  { clue: "☕ 🥐", answer: "sarapan", aliases: ["kopi roti"], hint: "Aktivitas pagi sebelum kerja" },
];

const TEBAK_BENDERA_BANK = [
  { flag: "🇮🇩", answer: "indonesia", aliases: ["ri"] },
  { flag: "🇲🇾", answer: "malaysia", aliases: [] },
  { flag: "🇸🇬", answer: "singapura", aliases: ["singapore"] },
  { flag: "🇯🇵", answer: "jepang", aliases: ["japan"] },
  { flag: "🇰🇷", answer: "korea selatan", aliases: ["korsel", "south korea"] },
  { flag: "🇸🇦", answer: "arab saudi", aliases: ["saudi arabia", "saudi"] },
  { flag: "🇵🇸", answer: "palestina", aliases: ["palestine"] },
  { flag: "🇹🇷", answer: "turki", aliases: ["turkey", "turkiye"] },
  { flag: "🇪🇬", answer: "mesir", aliases: ["egypt"] },
  { flag: "🇩🇪", answer: "jerman", aliases: ["germany"] },
  { flag: "🇫🇷", answer: "prancis", aliases: ["france"] },
  { flag: "🇬🇧", answer: "inggris", aliases: ["uk", "britania raya"] },
  { flag: "🇧🇷", answer: "brasil", aliases: ["brazil"] },
  { flag: "🇦🇺", answer: "australia", aliases: [] },
];

module.exports = {
  CAK_LONTONG_BANK,
  SUSUN_KATA_BANK,
  TEBAK_BENDERA_BANK,
  TEBAK_EMOJI_BANK,
};
