package shop.audit;

public final class LegacyAudit {
    private LegacyAudit() {}

    public static void record(String what) {
        System.out.println(what);
    }
}
