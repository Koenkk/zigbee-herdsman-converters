import {describe, expect, it} from "vitest";
import {findByDevice} from "../src/index";
import type {Base, Binary, Lock} from "../src/lib/exposes";
import {mockDevice} from "./utils";

const yaleC4Module = (modelID: string, manufacturerName: string) =>
    mockDevice(
        {
            modelID,
            manufacturerName,
            manufacturerID: 43690,
            powerSource: "Battery",
            endpoints: [
                {ID: 1, inputClusters: ["genBasic", "genAlarms", "genTime", "closuresDoorLock", 64512, "genPowerCfg"]},
                {ID: 196, inputClusters: ["genPowerCfg"]},
            ],
        },
        "EndDevice",
    );

describe("Yale ZYA-C4-MOD-S", () => {
    it("matches a module that reports model ID Cap", async () => {
        const definition = await findByDevice(yaleC4Module("Cap", "Yale"));
        expect(definition.model).toStrictEqual("ZYA-C4-MOD-S");
        expect(definition.vendor).toStrictEqual("Yale");
    });

    it("does not match Cap from another manufacturer", async () => {
        const definition = await findByDevice(yaleC4Module("Cap", "Acme"));
        expect(definition?.model).not.toStrictEqual("ZYA-C4-MOD-S");
    });

    it("reports lock events with the lock expose's state values", async () => {
        const device = yaleC4Module("Cap", "Yale");
        const definition = await findByDevice(device);
        const lockExpose = (definition.exposes as Base[]).find((x) => x.type === "lock") as Lock;
        const stateFeature = lockExpose.features.find((f) => f.property === "state") as Binary;
        const alarm = definition.fromZigbee.find((c) => c.cluster === "genAlarms");
        const run = (alarmcode: number) =>
            alarm.convert(
                definition,
                {data: {clusterid: 64512, alarmcode}, device, endpoint: device.getEndpoint(1)} as never,
                () => {},
                {},
                {
                    state: {},
                    device,
                    deviceExposesChanged: () => {},
                },
            );
        for (const [code, expected] of [
            [9, stateFeature.value_off],
            [18, stateFeature.value_on],
            [19, stateFeature.value_off],
            [21, stateFeature.value_on],
            [22, stateFeature.value_off],
            [27, stateFeature.value_on],
        ] as const) {
            expect((await run(code))?.state).toStrictEqual(expected);
        }
    });
});
