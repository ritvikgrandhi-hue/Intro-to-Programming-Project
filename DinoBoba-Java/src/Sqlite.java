import com.google.gson.JsonNull;
import com.google.gson.JsonObject;
import java.io.BufferedReader;
import java.io.BufferedWriter;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;

final class Sqlite {
    private static final String END = "__DINOBOBA_SQLITE_RESPONSE_END__";
    private final Path filename;
    private final String executable;

    Sqlite(Path filename, String executable) {
        this.filename = filename.toAbsolutePath();
        this.executable = executable;
    }

    interface Work<T> {
        T run(Connection connection) throws IOException;
    }

    void setup(String schema) throws IOException {
        try (Connection database = open()) {
            database.command("PRAGMA journal_mode=WAL;" + System.lineSeparator() + schema);
        }
    }

    <T> T transaction(boolean write, Work<T> work) throws IOException {
        // Closing the process without COMMIT rolls back any failed transaction.
        try (Connection database = open()) {
            database.command(write ? "BEGIN IMMEDIATE" : "BEGIN");
            T result = work.run(database);
            database.command("COMMIT");
            return result;
        }
    }

    private Connection open() throws IOException {
        return new Connection(executable, filename);
    }

    static final class Connection implements AutoCloseable {
        private final Process process;
        private final BufferedWriter input;
        private final BufferedReader output;

        Connection(String executable, Path filename) throws IOException {
            // An empty initialization file prevents local sqlite settings from changing the connection.
            String emptyFile = System.getProperty("os.name").startsWith("Windows") ? "NUL" : "/dev/null";
            process = new ProcessBuilder(executable, "-batch", "-bail", "-json", "-init", emptyFile,
                                         filename.toString()).redirectErrorStream(true).start();
            input = new BufferedWriter(new OutputStreamWriter(process.getOutputStream(), StandardCharsets.UTF_8));
            output = new BufferedReader(new InputStreamReader(process.getInputStream(), StandardCharsets.UTF_8));
            try {
                send(".timeout 8000");
            } catch (IOException error) {
                close();
                throw error;
            }
        }

        void command(String sql, Object... parameters) throws IOException {
            send(bind(sql, parameters) + ";");
        }

        List<JsonObject> rows(String sql, Object... parameters) throws IOException {
            String response = send(bind(sql, parameters) + ";");
            List<JsonObject> rows = new ArrayList<>();
            if (!response.isBlank()) {
                for (var element : Json.parse(response).getAsJsonArray()) {
                    rows.add(element.getAsJsonObject());
                }
            }
            return rows;
        }

        JsonObject one(String sql, Object... parameters) throws IOException {
            List<JsonObject> rows = rows(sql, parameters);
            return rows.isEmpty() ? null : rows.get(0);
        }

        private String send(String command) throws IOException {
            input.write(command);
            input.newLine();
            input.write(".print " + END);
            input.newLine();
            input.flush();
            StringBuilder response = new StringBuilder();
            String line;
            while ((line = output.readLine()) != null) {
                if (line.equals(END)) {
                    return response.toString();
                }
                response.append(line).append('\n');
            }
            throw new IOException("SQLite exited before returning a response.");
        }

        // Only internal SQL contains placeholders. User-supplied text is encoded as hex UTF-8.
        private static String bind(String sql, Object[] parameters) {
            String[] pieces = sql.split("\\?", -1);
            if (pieces.length != parameters.length + 1) {
                throw new IllegalArgumentException("Unexpected number of SQL parameters.");
            }
            StringBuilder result = new StringBuilder(pieces[0]);
            for (int i = 0; i < parameters.length; i++) {
                Object value = parameters[i];
                if (value == null || value instanceof JsonNull) {
                    result.append("NULL");
                } else if (value instanceof Integer || value instanceof Long) {
                    result.append(value);
                } else if (value instanceof Boolean flag) {
                    result.append(flag ? 1 : 0);
                } else if (value instanceof String text) {
                    String hex = HexFormat.of().formatHex(text.getBytes(StandardCharsets.UTF_8));
                    result.append("CAST(X'").append(hex).append("' AS TEXT)");
                } else {
                    throw new IllegalArgumentException("Unsupported SQL parameter type.");
                }
                result.append(pieces[i + 1]);
            }
            return result.toString();
        }

        @Override
        public void close() throws IOException {
            try {
                input.close();
                if (!process.waitFor(2, TimeUnit.SECONDS)) {
                    process.destroyForcibly();
                }
            } catch (InterruptedException error) {
                process.destroyForcibly();
                Thread.currentThread().interrupt();
                throw new IOException("Interrupted while closing SQLite.", error);
            } finally {
                if (process.isAlive()) {
                    process.destroyForcibly();
                }
                output.close();
            }
        }
    }
}
