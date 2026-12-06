final class OrderError extends RuntimeException {
    final int status;

    OrderError(String message) {
        this(message, 400);
    }

    OrderError(String message, int status) {
        super(message);
        this.status = status;
    }
}
