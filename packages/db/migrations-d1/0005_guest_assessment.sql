-- Assessment tanpa login (/c/<klinik>/cek): jawaban + hasil menempel ke pendaftaran. NULL = pendaftaran biasa.
ALTER TABLE `quick_registrations` ADD `assessment` text;
