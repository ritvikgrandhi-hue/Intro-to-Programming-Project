CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY,
    data TEXT NOT NULL,
    stock INTEGER NOT NULL CHECK(stock >= 0),
    available INTEGER NOT NULL CHECK(available IN (0, 1))
);
CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY,
    ticket TEXT NOT NULL UNIQUE,
    first_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    pickup TEXT NOT NULL,
    status TEXT NOT NULL,
    placed_at INTEGER NOT NULL,
    paid_at INTEGER,
    receipt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS feedback (
    id INTEGER PRIMARY KEY,
    rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
    topic TEXT NOT NULL,
    comment TEXT NOT NULL,
    created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS staff_sessions (token TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS rate_limits (
    bucket TEXT PRIMARY KEY,
    expires_at INTEGER NOT NULL,
    requests INTEGER NOT NULL
);
