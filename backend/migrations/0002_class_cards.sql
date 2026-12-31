-- Retain the existing hash for enrolment. Only the owner can retrieve a code.
ALTER TABLE classes ADD COLUMN code_box TEXT;
