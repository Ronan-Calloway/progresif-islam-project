/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

// [nomor_atom, simbol, nama_id, massa_atom, golongan/kategori]
const PERIODIC_ELEMENTS = [
  [1, "H", "Hidrogen", "1.008", "Nonlogam"], [2, "He", "Helium", "4.0026", "Gas Mulia"],
  [3, "Li", "Litium", "6.94", "Logam Alkali"], [4, "Be", "Berilium", "9.0122", "Logam Alkali Tanah"],
  [5, "B", "Boron", "10.81", "Metaloid"], [6, "C", "Karbon", "12.011", "Nonlogam"],
  [7, "N", "Nitrogen", "14.007", "Nonlogam"], [8, "O", "Oksigen", "15.999", "Nonlogam"],
  [9, "F", "Fluorin", "18.998", "Halogen"], [10, "Ne", "Neon", "20.180", "Gas Mulia"],
  [11, "Na", "Natrium", "22.990", "Logam Alkali"], [12, "Mg", "Magnesium", "24.305", "Logam Alkali Tanah"],
  [13, "Al", "Aluminium", "26.982", "Logam Pascatransisi"], [14, "Si", "Silikon", "28.085", "Metaloid"],
  [15, "P", "Fosfor", "30.974", "Nonlogam"], [16, "S", "Belerang", "32.06", "Nonlogam"],
  [17, "Cl", "Klorin", "35.45", "Halogen"], [18, "Ar", "Argon", "39.948", "Gas Mulia"],
  [19, "K", "Kalium", "39.098", "Logam Alkali"], [20, "Ca", "Kalsium", "40.078", "Logam Alkali Tanah"],
  [21, "Sc", "Skandium", "44.956", "Logam Transisi"], [22, "Ti", "Titanium", "47.867", "Logam Transisi"],
  [23, "V", "Vanadium", "50.942", "Logam Transisi"], [24, "Cr", "Kromium", "51.996", "Logam Transisi"],
  [25, "Mn", "Mangan", "54.938", "Logam Transisi"], [26, "Fe", "Besi", "55.845", "Logam Transisi"],
  [27, "Co", "Kobalt", "58.933", "Logam Transisi"], [28, "Ni", "Nikel", "58.693", "Logam Transisi"],
  [29, "Cu", "Tembaga", "63.546", "Logam Transisi"], [30, "Zn", "Seng", "65.38", "Logam Transisi"],
  [31, "Ga", "Galium", "69.723", "Logam Pascatransisi"], [32, "Ge", "Germanium", "72.630", "Metaloid"],
  [33, "As", "Arsen", "74.922", "Metaloid"], [34, "Se", "Selenium", "78.971", "Nonlogam"],
  [35, "Br", "Bromin", "79.904", "Halogen"], [36, "Kr", "Kripton", "83.798", "Gas Mulia"],
  [37, "Rb", "Rubidium", "85.468", "Logam Alkali"], [38, "Sr", "Stronsium", "87.62", "Logam Alkali Tanah"],
  [39, "Y", "Itrium", "88.906", "Logam Transisi"], [40, "Zr", "Zirkonium", "91.224", "Logam Transisi"],
  [41, "Nb", "Niobium", "92.906", "Logam Transisi"], [42, "Mo", "Molibdenum", "95.95", "Logam Transisi"],
  [43, "Tc", "Teknesium", "98", "Logam Transisi"], [44, "Ru", "Rutenium", "101.07", "Logam Transisi"],
  [45, "Rh", "Rodium", "102.91", "Logam Transisi"], [46, "Pd", "Paladium", "106.42", "Logam Transisi"],
  [47, "Ag", "Perak", "107.87", "Logam Transisi"], [48, "Cd", "Kadmium", "112.41", "Logam Transisi"],
  [49, "In", "Indium", "114.82", "Logam Pascatransisi"], [50, "Sn", "Timah", "118.71", "Logam Pascatransisi"],
  [51, "Sb", "Antimon", "121.76", "Metaloid"], [52, "Te", "Telurium", "127.60", "Metaloid"],
  [53, "I", "Yodium", "126.90", "Halogen"], [54, "Xe", "Xenon", "131.29", "Gas Mulia"],
  [55, "Cs", "Sesium", "132.91", "Logam Alkali"], [56, "Ba", "Barium", "137.33", "Logam Alkali Tanah"],
  [57, "La", "Lantanum", "138.91", "Lantanida"], [58, "Ce", "Serium", "140.12", "Lantanida"],
  [59, "Pr", "Praseodimium", "140.91", "Lantanida"], [60, "Nd", "Neodimium", "144.24", "Lantanida"],
  [61, "Pm", "Prometium", "145", "Lantanida"], [62, "Sm", "Samarium", "150.36", "Lantanida"],
  [63, "Eu", "Europium", "151.96", "Lantanida"], [64, "Gd", "Gadolinium", "157.25", "Lantanida"],
  [65, "Tb", "Terbium", "158.93", "Lantanida"], [66, "Dy", "Disprosium", "162.50", "Lantanida"],
  [67, "Ho", "Holmium", "164.93", "Lantanida"], [68, "Er", "Erbium", "167.26", "Lantanida"],
  [69, "Tm", "Tulium", "168.93", "Lantanida"], [70, "Yb", "Iterbium", "173.05", "Lantanida"],
  [71, "Lu", "Lutesium", "174.97", "Lantanida"], [72, "Hf", "Hafnium", "178.49", "Logam Transisi"],
  [73, "Ta", "Tantalum", "180.95", "Logam Transisi"], [74, "W", "Tungsten / Wolfram", "183.84", "Logam Transisi"],
  [75, "Re", "Renium", "186.21", "Logam Transisi"], [76, "Os", "Osmium", "190.23", "Logam Transisi"],
  [77, "Ir", "Iridium", "192.22", "Logam Transisi"], [78, "Pt", "Platina", "195.08", "Logam Transisi"],
  [79, "Au", "Emas", "196.97", "Logam Transisi"], [80, "Hg", "Raksa / Merkuri", "200.59", "Logam Transisi"],
  [81, "Tl", "Talium", "204.38", "Logam Pascatransisi"], [82, "Pb", "Timbal", "207.2", "Logam Pascatransisi"],
  [83, "Bi", "Bismut", "208.98", "Logam Pascatransisi"], [84, "Po", "Polonium", "209", "Logam Pascatransisi"],
  [85, "At", "Astatin", "210", "Halogen"], [86, "Rn", "Radon", "222", "Gas Mulia"],
  [87, "Fr", "Fransium", "223", "Logam Alkali"], [88, "Ra", "Radium", "226", "Logam Alkali Tanah"],
  [89, "Ac", "Aktinium", "227", "Aktinida"], [90, "Th", "Torium", "232.04", "Aktinida"],
  [91, "Pa", "Protaktinium", "231.04", "Aktinida"], [92, "U", "Uranium", "238.03", "Aktinida"],
  [93, "Np", "Neptunium", "237", "Aktinida"], [94, "Pu", "Plutonium", "244", "Aktinida"],
  [95, "Am", "Amerisium", "243", "Aktinida"], [96, "Cm", "Kurium", "247", "Aktinida"],
  [97, "Bk", "Berkelium", "247", "Aktinida"], [98, "Cf", "Kalifornium", "251", "Aktinida"],
  [99, "Es", "Einsteinium", "252", "Aktinida"], [100, "Fm", "Fermium", "257", "Aktinida"],
  [101, "Md", "Mendelevium", "258", "Aktinida"], [102, "No", "Nobelium", "259", "Aktinida"],
  [103, "Lr", "Lawrensium", "266", "Aktinida"], [104, "Rf", "Rutherfordium", "267", "Logam Transisi"],
  [105, "Db", "Dubnium", "268", "Logam Transisi"], [106, "Sg", "Seaborgium", "269", "Logam Transisi"],
  [107, "Bh", "Bohrium", "270", "Logam Transisi"], [108, "Hs", "Hasium", "277", "Logam Transisi"],
  [109, "Mt", "Meitnerium", "278", "Tidak Diketahui"], [110, "Ds", "Darmstadtium", "281", "Tidak Diketahui"],
  [111, "Rg", "Roentgenium", "282", "Tidak Diketahui"], [112, "Cn", "Kopernisium", "285", "Logam Transisi"],
  [113, "Nh", "Nihonium", "286", "Logam Pascatransisi"], [114, "Fl", "Flerovium", "289", "Logam Pascatransisi"],
  [115, "Mc", "Moskovium", "290", "Logam Pascatransisi"], [116, "Lv", "Livermorium", "293", "Logam Pascatransisi"],
  [117, "Ts", "Tenesin", "294", "Halogen"], [118, "Og", "Oganeson", "294", "Gas Mulia"],
];

const JOKES_BANK = [
  "Kenapa programmer tidak suka alam terbuka? Karena terlalu banyak bug.",
  "Sayur apa yang jago nyanyi? Kolplay!",
  "Apa bedanya kamu sama WiFi? Kalau WiFi nyambung ke router, kalau kamu nyambung di hati... tapi putus-putus.",
  "Hewan apa yang paling taat aturan? Bebek, soalnya selalu baris rapi.",
  "Kenapa keyboard komputer nggak pernah ngantuk? Karena punya dua Shift.",
  "Benda apa yang kalau dipotong malah tambah tinggi? Celana panjang!",
  "Kenapa air mata warnanya bening? Kalau ijo namanya air matcha.",
];

module.exports = {
  JOKES_BANK,
  PERIODIC_ELEMENTS,
};
