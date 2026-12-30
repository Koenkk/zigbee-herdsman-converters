import {describe, expect, it} from "vitest";
import {findByDevice} from "../src/index";
import type {Fz, KeyValueAny} from "../src/lib/types";
import {mockDevice} from "./utils";

describe("Vimar 02973.B", () => {
    it.each([
        [0, "idle"],
        [1, "heat"],
        [256, "idle"],
        [257, "heat"],
    ])("maps runningState %i to %s", async (runningState, expected) => {
        const device = mockDevice({modelID: "WheelThermostat_v1.0", endpoints: [{ID: 10, inputClusters: ["hvacThermostat"]}]});
        const definition = await findByDevice(device);
        const converter = definition.fromZigbee.find((c) => c.cluster === "hvacThermostat");
        const msg = {data: {runningState, localTemp: 2000}, type: "attributeReport", cluster: "hvacThermostat", device} as unknown as Fz.Message;
        const result = converter.convert(definition, msg, () => {}, {}, {device, state: {}} as unknown as Fz.Meta) as KeyValueAny;
        expect(result).toMatchObject({running_state: expected, local_temperature: 20});
    });
});
