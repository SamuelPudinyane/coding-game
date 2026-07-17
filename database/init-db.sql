-- Run this file as the existing PostgreSQL administrator.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'Game') THEN
    CREATE ROLE "Game" LOGIN PASSWORD 'Malvapudding78*';
  ELSE
    ALTER ROLE "Game" WITH LOGIN PASSWORD 'Malvapudding78*';
  END IF;
END $$;

SELECT 'CREATE DATABASE codequest OWNER "Game"'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'codequest')\gexec
GRANT ALL PRIVILEGES ON DATABASE codequest TO "Game";

-- Permit the application role to create its tables in the postgres database.
GRANT CONNECT ON DATABASE postgres TO "Game";
\connect postgres
GRANT USAGE, CREATE ON SCHEMA public TO "Game";
