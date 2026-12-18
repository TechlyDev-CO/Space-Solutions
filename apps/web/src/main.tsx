// The saw guide uses the entire viewport and has an isolated layout.
const query = new URLSearchParams(location.search);
if (query.has("cutlist") && !["view", "quote", "token"].some((key) => query.has(key))) {
  void import("./cutting/start");
} else {
  void import("./workspace");
}
