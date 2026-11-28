import { describe, it, expect } from "bun:test";
import { allowedIds, isDriveId, servableType, subForClient } from "../public";

describe("isDriveId", () => {
  it("accepts Drive-shaped ids and rejects junk", () => {
    expect(isDriveId("1PA_5pgWk-_enF-AsknqYxt7biqU9UweR")).toBe(true);
    expect(isDriveId("abcABC0123456789")).toBe(true);
    expect(isDriveId("short")).toBe(false); // under 10 chars
    expect(isDriveId("../../etc/passwd")).toBe(false);
    expect(isDriveId("has space here")).toBe(false);
    expect(isDriveId("")).toBe(false);
    expect(isDriveId(null)).toBe(false);
    expect(isDriveId(undefined)).toBe(false);
  });
});

describe("allowedIds", () => {
  it("collects bundle, full-image, and thumbnail ids the manifest references", () => {
    const set = allowedIds({
      data: { "pics.json": "PICS", "plants.json": "PLANTS" },
      images: {
        "full-a": { thumb: "thumb-a" },
        "full-b": { thumb: null },
      },
    });
    expect([...set].sort()).toEqual(["PICS", "PLANTS", "full-a", "full-b", "thumb-a"].sort());
  });

  it("is empty for a manifest with no data or images", () => {
    expect(allowedIds({}).size).toBe(0);
  });

  it("does not admit an unreferenced id (the open-proxy guard)", () => {
    const set = allowedIds({ data: { "pics.json": "PICS" }, images: {} });
    expect(set.has("PICS")).toBe(true);
    expect(set.has("some-other-public-file")).toBe(false);
  });
});

describe("subForClient", () => {
  const CLIENT = "123-abc.apps.googleusercontent.com";

  it("returns the sub for a token issued to this client", () => {
    expect(subForClient({ aud: CLIENT, sub: "110248495921238986420" }, CLIENT)).toBe(
      "110248495921238986420",
    );
  });

  it("refuses a token issued to another client (the replay guard)", () => {
    expect(
      subForClient({ aud: "999-other.apps.googleusercontent.com", sub: "1102" }, CLIENT),
    ).toBeNull();
  });

  it("refuses a missing audience or sub", () => {
    expect(subForClient({ sub: "1102" }, CLIENT)).toBeNull();
    expect(subForClient({ aud: CLIENT }, CLIENT)).toBeNull();
    expect(subForClient({ aud: CLIENT, sub: "" }, CLIENT)).toBeNull();
  });

  it("fails closed when no client id is configured", () => {
    expect(subForClient({ aud: "", sub: "1102" }, "")).toBeNull();
  });
});

describe("servableType", () => {
  it("serves manifests and bundles only as JSON", () => {
    expect(servableType("application/json", "json")).toBe("application/json");
    expect(servableType("application/json; charset=UTF-8", "json")).toBe("application/json");
    expect(servableType("text/html", "json")).toBeNull();
    expect(servableType("text/plain", "json")).toBeNull();
    expect(servableType("image/jpeg", "json")).toBeNull();
  });

  it("serves images only as raster image types", () => {
    expect(servableType("image/jpeg", "image")).toBe("image/jpeg");
    expect(servableType("IMAGE/PNG", "image")).toBe("image/png");
    expect(servableType("image/webp", "image")).toBe("image/webp");
  });

  it("refuses anything a browser could run on the proxy's origin", () => {
    expect(servableType("text/html", "image")).toBeNull();
    expect(servableType("text/html; charset=utf-8", "image")).toBeNull();
    expect(servableType("image/svg+xml", "image")).toBeNull();
    expect(servableType("application/xhtml+xml", "image")).toBeNull();
    expect(servableType("application/json", "image")).toBeNull();
  });

  it("refuses a missing or empty type", () => {
    expect(servableType(null, "image")).toBeNull();
    expect(servableType("", "json")).toBeNull();
    expect(servableType("application/octet-stream", "image")).toBeNull();
  });
});
