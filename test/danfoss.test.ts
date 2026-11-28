import {describe, expect, it} from "vitest";
import {findByDevice} from "../src/index";
import type {Fz} from "../src/lib/types";
import {mockDevice} from "./utils";

describe("Danfoss Ally", () => {
    it.each([
        [0, "none"],
        [1, "in_progress"],
        [2, "found"],
        [4, "lost"],
        [5, "lost_in_progress"],
    ])("converts adaptation status %i to %s", async (raw, status) => {
        const device = mockDevice({modelID: "eTRV0100", endpoints: [{ID: 1, inputClusters: ["hvacThermostat"]}]});
        const definition = await findByDevice(device);
        const msg: Fz.Message<
            "hvacThermostat",
            {attributes: {danfossAdaptionRunStatus: number}; commands: never; commandResponses: never},
            "attributeReport"
        > = {
            data: {danfossAdaptionRunStatus: raw},
            device,
            endpoint: device.getEndpoint(1),
            type: "attributeReport",
            cluster: "hvacThermostat",
            groupID: 0,
            linkquality: 100,
            meta: {rawData: Buffer.alloc(0)},
        };
        const payload = {};
        for (const converter of definition.fromZigbee) {
            if (converter.cluster === msg.cluster && converter.type.includes(msg.type)) {
                Object.assign(payload, await converter.convert(definition, msg, () => {}, {}, {device, state: {}, deviceExposesChanged: () => {}}));
            }
        }

        expect(payload).toEqual({adaptation_run_status: status});
    });
});
