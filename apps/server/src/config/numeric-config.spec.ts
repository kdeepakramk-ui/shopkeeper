import { ConfigService } from "@nestjs/config";
import { getIntegerConfig } from "./numeric-config";

describe("getIntegerConfig", () => {
  it("uses the fallback when the setting is absent", () => {
    const config = new ConfigService({});

    expect(getIntegerConfig(config, "PORT", 3000, 1, 65535)).toBe(3000);
  });

  it("parses an in-range integer setting", () => {
    const config = new ConfigService({ PORT: "8080" });

    expect(getIntegerConfig(config, "PORT", 3000, 1, 65535)).toBe(8080);
  });

  it.each(["", "1.5", "0", "65536", "invalid"])(
    "rejects invalid setting %s",
    (value) => {
      const config = new ConfigService({ PORT: value });

      expect(() => getIntegerConfig(config, "PORT", 3000, 1, 65535)).toThrow(
        "PORT must be an integer between 1 and 65535.",
      );
    },
  );
});
