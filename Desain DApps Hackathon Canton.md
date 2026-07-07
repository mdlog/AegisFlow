# **Product Requirements Document (PRD): AegisFlow**

## **1\. Ringkasan Bisnis (1-Page Business Brief)**

**Problem Statement (Pernyataan Masalah):** Ekosistem institusional membutuhkan alur kerja bisnis untuk aset dunia nyata (*Real-World Assets*/RWA) yang sederhana, siap diuji coba (*pilot-ready*), dan dapat dijalankan di lingkungan produksi tanpa mengorbankan privasi. Saat ini, proses pembiayaan anjak piutang (*invoice factoring*) memakan waktu lama dan rawan penipuan faktur ganda. Di sisi lain, memigrasikan proses ini ke blockchain publik konvensional tidak dimungkinkan karena akan mengekspos data rahasia komersial (seperti volume transaksi dan diskonto) kepada pesaing pasar1.  
**Use Case:**  
Pembiayaan Rantai Pasok (*Supply Chain Financing*) dan Anjak Piutang dengan menggunakan standar privasi institusional dan penyelesaian transaksi seketika (*atomic settlement*) berbasis cETH.  
**Ideal Customer Profile (ICP):**

* **Pemasok (Issuer):** Usaha Kecil Menengah (UKM) atau vendor korporat yang membutuhkan likuiditas instan dari faktur yang belum jatuh tempo.  
* **Pembeli (Observer/Signatory):** Korporasi besar (debitur) yang memverifikasi keabsahan dokumen tagihan tanpa perlu mengubah termin pembayaran internal mereka.  
* **Penyedia Dana / Funder (Holder):** Institusi keuangan, bank, atau *hedge fund* Web3 yang memiliki modal likuid (seperti cETH) dan mencari instrumen imbal hasil jangka pendek yang aman dan terverifikasi secara matematis3.

**Model Bisnis (Who Pays):**

* Pemasok membayar biaya diskonto (bunga persentase) kepada Penyedia Dana karena menerima uang lebih awal.  
* Platform AegisFlow mengenakan biaya rute (*routing fee*) tetap yang dieksekusi secara otomatis oleh kontrak pintar pada saat transaksi selesai.

**Why Canton:** Canton Network adalah satu-satunya infrastruktur blockchain yang memisahkan lapisan pengurutan (*sequencer*) dari lapisan validasi, memungkinkan privasi tingkat sub-transaksi berdasarkan prinsip perlu-tahu (*need-to-know*)4. Penggunaan kontrak pintar Daml memastikan bahwa detail kesepakatan komersial hanya dapat dilihat oleh pihak yang terlibat langsung, sekaligus memungkinkan integrasi penyelesaian atomik lintas aplikasi tanpa risiko pihak ketiga5.

## **2\. Alur Kerja *End-to-End* (Siklus MVP)**

AegisFlow menggunakan pendekatan status kontrak aktif (berbasis UTXO-style di Daml) untuk memastikan integritas dari awal hingga akhir4.

1. **Create (Tokenisasi RWA):** Pemasok membuat draf dokumen piutang di platform. Pembeli meninjau draf tersebut dan memberikan persetujuan (tanda tangan kriptografis). Sistem kemudian mencetak kontrak pintar VerifiedInvoice yang aktif di jaringan, membuktikan bahwa aset dunia nyata tersebut kini sah berada di *on-chain*6.  
2. **Update Status (Penawaran Pembiayaan):** Pemasok mengubah status faktur pasif menjadi aset yang dapat didiskontokan dengan memicu pilihan (*choice*) untuk membuat FactoringProposal. Melalui fitur pengungkapan selektif, Pemasok hanya mengizinkan daftar Penyedia Dana tertentu untuk melihat penawaran ini4.  
3. **Transfer / Fulfill (Penyelesaian Atomik dengan cETH):** Penyedia Dana menyetujui proposal. Kontrak EscrowSettlement mengambil alih dan menjalankan mekanisme *Delivery-versus-Payment* (DvP). Dalam satu transaksi yang tidak dapat dibagi (*atomic*): hak kepemilikan VerifiedInvoice berpindah ke Penyedia Dana, dan pada milidetik yang sama, saldo **cETH** milik Penyedia Dana ditransfer ke Pemasok8. Ini memenuhi syarat kompetisi untuk menciptakan "perubahan status (*state change*) yang nyata" menggunakan cETH.  
4. **Audit / Report (Pelunasan & Visibilitas):** Pihak berwenang (seperti auditor internal atau regulator) yang diberikan hak *Observer* di dalam Daml dapat menarik laporan riwayat transaksi tanpa bisa memodifikasinya5. Saat faktur jatuh tempo, Pembeli mentransfer dana pelunasan langsung ke Penyedia Dana selaku pemilik sah dokumen yang baru.

## **3\. Desain Antarmuka Ringan (Lightweight UI)**

Aplikasi dibangun sebagai *Single Page Application* (SPA) menggunakan kerangka kerja modern (React/TypeScript) yang menyajikan tampilan secara dinamis berdasarkan peran (*Party ID*) pengguna yang masuk.

* **Role: Pemasok (Issuer Dashboard)**  
  * **Fungsi:** Formulir input "Buat Tagihan Baru", tabel pelacakan status faktur (Draf, Disetujui, Didanai), dan dasbor portofolio yang menampilkan saldo cETH yang berhasil dicairkan.  
* **Role: Penyedia Dana (Funder / Holder Console)**  
  * **Fungsi:** Tampilan daftar pesanan privat (*private order book*) yang hanya memunculkan FactoringProposal di mana mereka memiliki akses visibilitas. Terdapat tombol aksi tunggal "Danai dengan cETH" yang secara otomatis akan menghitung rasio diskonto dan memicu otorisasi dompet8.  
* **Role: Pembeli / Auditor (Observer Portal)**  
  * **Fungsi:** Antarmuka *read-only* minimalis untuk memverifikasi faktur yang tertunda dan melihat riwayat perpindahan tangan dokumen tagihan tanpa mengekspos strategi bisnis mereka ke publik7.

## **4\. Rencana Uji Coba Singkat (Pilot Plan & Integrasi yang Dibutuhkan)**

Untuk memastikan MVP ini selesai dalam jendela waktu *hackathon* (5 minggu) dan siap untuk demonstrasi produksi, rencana pengembangan akan dieksekusi dalam tiga langkah utama dengan memanfaatkan *Builder Tools* Canton10:  
**Langkah 1: Setup Lingkungan & Logika Inti (Menggunakan Builder Tools)**

* Mengerahkan infrastruktur lokal menggunakan **cn-quickstart**. Alat ini menyediakan *Participant Node*, *Super Validator*, dan sistem otentikasi OAuth2 (Keycloak) melalui Docker, sehingga tim tidak perlu membangun infrastruktur dari nol11.  
* Mengembangkan dan menguji logika otorisasi kontrak pintar Daml (VerifiedInvoice dan EscrowSettlement) secara interaktif menggunakan terminal **Daml Shell** dan **Canton Console** untuk memvalidasi privasi multi-pihak13.

**Langkah 2: Required Integration 1 \- Standar dApp API (CIP-0103)**

* Mengintegrasikan *frontend* AegisFlow dengan standar **CIP-0103**. Hal ini memisahkan logika antarmuka pengguna dari penyedia dompet14. Pengguna (Pemasok maupun Funder) dapat masuk dan menandatangani transaksi DvP melalui solusi kustodian pihak ketiga atau dompet mandiri (seperti 5N Loop Wallet) secara mulus15.

**Langkah 3: Required Integration 2 \- Standar Token cETH (CIP-0056)**

* Mengimplementasikan pustaka interaksi token (seperti logika pada cbtc-lib / Canton Token Standard **CIP-0056**) untuk membaca status dompet dan memproses penyelesaian akhir16.  
* **Pilot Demo Eksekusi:** Menjalankan alur demonstrasi di mana entitas A membuat tagihan $50.000, entitas B menyetujui, dan entitas C langsung mengirimkan aset cETH ekuivalen untuk mengeksekusi *smart contract*18. Proses ini akan mendemonstrasikan metrik perubahan status yang solid untuk penjurian *Bounty* cETH.

#### **Karya yang dikutip**

1. Visa Joins Canton Network: Why. For years, institutional blockchain… | by \[NODERS\]TEAM | Medium, [https://medium.com/@NODERS\_TEAM/visa-joins-canton-network-why-ba59263a63e3](https://medium.com/@NODERS_TEAM/visa-joins-canton-network-why-ba59263a63e3)  
2. Trade finance \- Joint Money Laundering Steering Group, [https://www.jmlsg.org.uk/wp-content/uploads/2022/08/Board-approved\_Sector-15\_22092021.pdf](https://www.jmlsg.org.uk/wp-content/uploads/2022/08/Board-approved_Sector-15_22092021.pdf)  
3. Start Using CBTC \- BitSafe \- Put Your Bitcoin to Work | Institutional Bitcoin Yield on Canton, [https://www.bitsafe.finance/cbtc](https://www.bitsafe.finance/cbtc)  
4. Deep Dive on Permissioned Blockchains \- The Canton Network \- The Flashbots Collective, [https://collective.flashbots.net/t/deep-dive-on-permissioned-blockchains-the-canton-network/5517](https://collective.flashbots.net/t/deep-dive-on-permissioned-blockchains-the-canton-network/5517)  
5. Technology \- Canton Network Technical Architecture, [https://canton-network.info/technology.html](https://canton-network.info/technology.html)  
6. Create valuable connections on the Canton Network, [https://www.canton.network/connect](https://www.canton.network/connect)  
7. DAML Driven Development: MV37 and HMLR | by Digital Asset \- Medium, [https://medium.com/daml-driven/daml-driven-development-mv37-and-hmlr-40801b8b12be](https://medium.com/daml-driven/daml-driven-development-mv37-and-hmlr-40801b8b12be)  
8. cETH by onRails \- Canton ecosystem, [https://www.cantonecosystem.com/ecosystem/ceth-by-onrails](https://www.cantonecosystem.com/ecosystem/ceth-by-onrails)  
9. Ledger Model — Digital Asset's platform documentation \- DAML, [https://docs.digitalasset.com/overview/3.4/explanations/ledger-model/index.html](https://docs.digitalasset.com/overview/3.4/explanations/ledger-model/index.html)  
10. Canton Network Developer Experience and Tooling Survey Analysis (2026), [https://discuss.daml.com/t/canton-network-developer-experience-and-tooling-survey-analysis-2026/8412](https://discuss.daml.com/t/canton-network-developer-experience-and-tooling-survey-analysis-2026/8412)  
11. Canton Network quickstart project structure — Digital Asset's platform documentation, [https://docs.digitalasset.com/build/3.5/quickstart/configure/project-structure-overview.html](https://docs.digitalasset.com/build/3.5/quickstart/configure/project-structure-overview.html)  
12. Canton Network Guide: Overview, Architecture, App Development \- Unistory, [https://unistory.app/blog/canton-network-from-sandbox-to-mainnet/](https://unistory.app/blog/canton-network-from-sandbox-to-mainnet/)  
13. Explore the Canton Network Application Quickstart demo \- Daml, [https://docs.digitalasset.com/build/3.4/quickstart/operate/explore-the-demo.html](https://docs.digitalasset.com/build/3.4/quickstart/operate/explore-the-demo.html)  
14. cips/cip-0103/cip-0103.md at main · canton-foundation/cips \- GitHub, [https://github.com/canton-foundation/cips/blob/main/cip-0103/cip-0103.md](https://github.com/canton-foundation/cips/blob/main/cip-0103/cip-0103.md)  
15. Canton Network Ecosystem, [https://www.cantonecosystem.com/?cards\_utilities\_equal=developer-tools](https://www.cantonecosystem.com/?cards_utilities_equal=developer-tools)  
16. cips/cip-0056/cip-0056.md at main · canton-foundation/cips \- GitHub, [https://github.com/canton-foundation/cips/blob/main/cip-0056/cip-0056.md](https://github.com/canton-foundation/cips/blob/main/cip-0056/cip-0056.md)  
17. GitHub \- DLC-link/cbtc-lib: A library of helper functions to Mint, Burn, and Transfer CBTC tokens on the Canton Network., [https://github.com/DLC-link/cbtc-lib](https://github.com/DLC-link/cbtc-lib)  
18. Canton Network Ecosystem, [https://www.cantonecosystem.com/](https://www.cantonecosystem.com/)