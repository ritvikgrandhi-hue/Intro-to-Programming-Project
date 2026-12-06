import com.google.gson.Gson;
import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonNull;
import com.google.gson.JsonObject;
import com.google.gson.internal.Streams;
import com.google.gson.stream.JsonReader;
import com.google.gson.stream.JsonToken;
import java.io.IOException;
import java.io.StringReader;

final class Json {
    private static final Gson GSON = new Gson();

    static JsonElement parse(String text) {
        try (var reader = new JsonReader(new StringReader(text))) {
            reader.setLenient(false);
            JsonElement value = Streams.parse(reader);
            if (reader.peek() != JsonToken.END_DOCUMENT) {
                throw new IllegalArgumentException("Extra data after JSON value.");
            }
            return value;
        } catch (IOException error) {
            throw new IllegalArgumentException("Invalid JSON.", error);
        }
    }

    static JsonObject object(Object... entries) {
        JsonObject result = new JsonObject();
        for (int i = 0; i < entries.length; i += 2) {
            Object value = entries[i + 1];
            JsonElement element = value instanceof JsonElement json ? json : GSON.toJsonTree(value);
            result.add((String) entries[i], element);
        }
        return result;
    }

    static void addAll(JsonObject target, JsonObject values) {
        for (var entry : values.entrySet()) {
            target.add(entry.getKey(), entry.getValue());
        }
    }

    static boolean blank(JsonElement value) {
        return value == null || value instanceof JsonNull;
    }

    static boolean isString(JsonElement value) {
        return value != null && value.isJsonPrimitive() && value.getAsJsonPrimitive().isString();
    }

    static boolean isBoolean(JsonElement value) {
        return value != null && value.isJsonPrimitive() && value.getAsJsonPrimitive().isBoolean();
    }

    static boolean wholeNumber(JsonElement value) {
        return value != null && value.isJsonPrimitive() && value.getAsJsonPrimitive().isNumber()
            && value.toString().matches("-?(0|[1-9][0-9]*)");
    }

    static String text(JsonObject object, String key) {
        return object.get(key).getAsString();
    }

    static int number(JsonObject object, String key) {
        return object.get(key).getAsInt();
    }

    static JsonArray array(JsonObject object, String key) {
        return object.getAsJsonArray(key);
    }
}
