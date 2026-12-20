import {describe, expect, it, vi} from "vitest";
import {findByDevice} from "../src/index";
import type {Fz, Tz} from "../src/lib/types";
import {mockDevice} from "./utils";

const ATLANTIC_GROUP = 0x125b;

async function naviclim() {
    const device = mockDevice({modelID: "Adapter Zigbee FUJITSU", endpoints: [{ID: 1, inputClusters: ["hvacThermostat", "hvacFanCtrl"]}]}, "Router");
    const definition = await findByDevice(device);
    expect(definition.model).toBe("GW003-AS-IN-TE-FC");
    return {device, definition, endpoint: device.getEndpoint(1)};
}

describe("Atlantic GW003-AS-IN-TE-FC quiet_fan", () => {
    it("is read with the manufacturer code", async () => {
        const {device, definition, endpoint} = await naviclim();
        endpoint.read = vi.fn();
        const converter = definition.toZigbee.find((c) => c.key?.includes("quiet_fan"));
        await converter.convertGet(endpoint, "quiet_fan", {device, mapped: definition, message: {}, options: {}, state: {}} as unknown as Tz.Meta);
        expect(endpoint.read).toHaveBeenCalledWith("hvacFanCtrl", [4096], {manufacturerCode: ATLANTIC_GROUP});
    });

    it.each([
        [0, false],
        [1, true],
    ])("converts a read response of %s to %s", async (raw, expected) => {
        const {device, definition, endpoint} = await naviclim();
        const result = {};
        for (const converter of definition.fromZigbee.filter((c) => c.cluster === "hvacFanCtrl" && c.type.includes("readResponse"))) {
            const msg = {data: {4096: raw}, endpoint, device, meta: {}, groupID: 0, type: "readResponse", cluster: "hvacFanCtrl", linkquality: 0};
            Object.assign(result, await converter.convert(definition, msg as never, () => {}, {}, {device, state: {}} as unknown as Fz.Meta));
        }
        expect(result).toStrictEqual({quiet_fan: expected});
    });
});
