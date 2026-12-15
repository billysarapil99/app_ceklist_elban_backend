CREATE DATABASE IF NOT EXISTS ceklist_elban CHARACTER SET utf8mb4;
USE ceklist_elban;

CREATE TABLE pengguna (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nama VARCHAR(100) NOT NULL,
  username VARCHAR(50) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  peran ENUM('admin','petugas','pembimbing') NOT NULL DEFAULT 'petugas',
  aktif TINYINT(1) NOT NULL DEFAULT 1,
  dibuat_pada TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE jenis_peralatan (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nama VARCHAR(100) NOT NULL UNIQUE
);

CREATE TABLE peralatan (
  id INT AUTO_INCREMENT PRIMARY KEY,
  no_urut INT NOT NULL UNIQUE,
  nama VARCHAR(150) NOT NULL,
  jenis_id INT NOT NULL,
  lokasi VARCHAR(150) NOT NULL,
  aktif TINYINT(1) NOT NULL DEFAULT 1,
  FOREIGN KEY (jenis_id) REFERENCES jenis_peralatan(id)
);

CREATE TABLE ceklist (
  id INT AUTO_INCREMENT PRIMARY KEY,
  tanggal DATE NOT NULL UNIQUE,
  waktu_mulai TIME NOT NULL,
  waktu_selesai TIME NULL,
  pemberi_perintah VARCHAR(100) NOT NULL,
  dibuat_oleh INT NOT NULL,
  dibuat_pada TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (dibuat_oleh) REFERENCES pengguna(id)
);

CREATE TABLE detail_ceklist (
  id INT AUTO_INCREMENT PRIMARY KEY,
  ceklist_id INT NOT NULL,
  peralatan_id INT NOT NULL,
  kondisi ENUM('normal','tidak_normal') NOT NULL,
  keterangan TEXT NULL,
  UNIQUE (ceklist_id, peralatan_id),
  FOREIGN KEY (ceklist_id) REFERENCES ceklist(id) ON DELETE CASCADE,
  FOREIGN KEY (peralatan_id) REFERENCES peralatan(id)
);

CREATE TABLE petugas_ceklist (
  ceklist_id INT NOT NULL,
  pengguna_id INT NOT NULL,
  PRIMARY KEY (ceklist_id, pengguna_id),
  FOREIGN KEY (ceklist_id) REFERENCES ceklist(id) ON DELETE CASCADE,
  FOREIGN KEY (pengguna_id) REFERENCES pengguna(id)
);