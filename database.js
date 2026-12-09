// Create tables, prepare reusable queries and load starter stock.
const { DatabaseSync } = require("node:sqlite");
const { products } = require("./menu");

function openDatabase(filename, demo) {
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA busy_timeout = 8000;
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY,
      data TEXT NOT NULL,
      stock INTEGER NOT NULL CHECK (stock >= 0),
      available INTEGER NOT NULL CHECK (available IN (0, 1))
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
      rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
      topic TEXT NOT NULL,
      comment TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS staff_sessions (
      token TEXT PRIMARY KEY,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS rate_limits (
      bucket TEXT PRIMARY KEY,
      expires_at INTEGER NOT NULL,
      requests INTEGER NOT NULL
    );
  `);

  // Prepare each query once per connection. Bind values when the query runs.
  const statements = new Map();
  function sql(query) {
    if (!statements.has(query)) statements.set(query, db.prepare(query));
    return statements.get(query);
  }

  // Keep an operation such as saving the order and reserving stock all-or-nothing.
  function transaction(operation) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = operation();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  // Seed missing products while keeping saved staff edits and stock counts.
  transaction(() => {
    const insert = sql("INSERT OR IGNORE INTO products VALUES (?, ?, ?, ?)");
    for (const item of products) {
      const available = demo && item.available;
      const stock = available ? (item.id === 4 ? 2 : 16) : 0;
      insert.run(item.id, JSON.stringify(item), stock, Number(available));
    }
  });

  return { sql, transaction, close: () => db.close() };
}

module.exports = { openDatabase };
