import {describe, expect, it, vi} from "vitest";
import {findByDevice} from "../src/index";
import type {KeyValueAny, Tz} from "../src/lib/types";
import {mockDevice} from "./utils";

describe("Climax SRAC-23B-ZBSR", () => {
    // The siren reads the info byte as `mode | strobe << 4 | level << 6`
    it.each([
        [{mode: "burglar", level: "low", strobe: false, duration: 3}, 0x01],
        [{mode: "burglar", level: "very_high", strobe: false, duration: 3}, 0xc1],
        [{mode: "emergency", level: "medium", strobe: true, duration: 3}, 0x53],
        [{mode: "stop"}, 0x00],
    ])("sends warning %j as info byte %i", async (value: KeyValueAny, startwarninginfo) => {
        const device = mockDevice({
            modelID: "SRAC_00.00.03.02TC",
            endpoints: [{ID: 1, inputClusters: ["genBasic", "genIdentify", "ssIasZone", "ssIasWd"]}],
        });
        const endpoint = device.getEndpoint(1);
        const definition = await findByDevice(device);
        expect(definition.model).toBe("SRAC-23B-ZBSR");

        const meta = {message: {}, device, mapped: definition, options: {}, state: {}, publish: vi.fn()} as unknown as Tz.Meta;
        await definition.toZigbee.find((c) => c.key?.includes("warning")).convertSet(endpoint, "warning", value, meta);

        expect(endpoint.command).toHaveBeenCalledExactlyOnceWith(
            "ssIasWd",
            "startWarning",
            expect.objectContaining({startwarninginfo}),
            expect.anything(),
        );
    });
});
