import {describe, expect, it} from "vitest";
import {findByDevice} from "../src/index";
import {mockDevice} from "./utils";

const batteryConverter = async (manufacturerName: string) => {
    const device = mockDevice({
        modelID: "TS0207",
        manufacturerName,
        endpoints: [{ID: 1, inputClusters: ["genPowerCfg"], inputClusterIDs: [1]}],
    });
    const definition = await findByDevice(device);
    const converter = definition?.fromZigbee?.find((candidate) => candidate.cluster === "genPowerCfg");
    return {converter, definition, device};
};

const convert = async (manufacturerName: string, data: Record<string, number>, state: Record<string, unknown> = {}) => {
    const {converter, definition, device} = await batteryConverter(manufacturerName);
    return converter?.convert(
        definition,
        {
            data,
            device,
            endpoint: device.getEndpoint(1),
            meta: {rawData: Buffer.from([])},
            groupID: 0,
            type: "attributeReport",
            cluster: "genPowerCfg",
            linkquality: 0,
        },
        null,
        {},
        {state, device, deviceExposesChanged: () => {}},
    );
};

describe("Tuya TS0207 battery quirk", () => {
    it("suppresses the fixed raw 1% value when the device does not report a low battery", async () => {
        expect(await convert("_TZ3000_upgcbody", {batteryPercentageRemaining: 2})).toStrictEqual({battery: null});
    });

    it("keeps the raw 1% value when the device reports battery_low", async () => {
        expect(await convert("_TZ3000_upgcbody", {batteryPercentageRemaining: 2}, {battery_low: true})).toStrictEqual({
            battery: 1,
        });
    });

    it("keeps the raw 1% value when the current report says battery_low", async () => {
        expect(await convert("_TZ3000_upgcbody", {batteryPercentageRemaining: 2, batteryAlarmState: 8})).toStrictEqual({
            battery: 1,
            battery_low: true,
        });
    });

    it("keeps real percentage values", async () => {
        expect(await convert("_TZ3000_upgcbody", {batteryPercentageRemaining: 190})).toStrictEqual({battery: 95});
    });

    it("reports both a valid percentage and voltage", async () => {
        expect(await convert("_TZ3000_upgcbody", {batteryPercentageRemaining: 170, batteryVoltage: 29})).toStrictEqual({battery: 85, voltage: 2900});
    });

    it("publishes voltage when it arrives without a percentage", async () => {
        expect(await convert("_TZ3000_upgcbody", {batteryVoltage: 29})).toStrictEqual({voltage: 2900});
    });

    it("suppresses a bogus percentage but still exposes voltage", async () => {
        expect(await convert("_TZ3000_upgcbody", {batteryPercentageRemaining: 2, batteryVoltage: 29})).toStrictEqual({battery: null, voltage: 2900});
    });

    it("does not change other TS0207 manufacturers", async () => {
        expect(await convert("_TZ3000_ocjlo4ea", {batteryPercentageRemaining: 2})).toStrictEqual({battery: 1});
    });

    it("configures voltage reporting only for the affected fingerprint", async () => {
        for (const [manufacturerName, expectVoltage] of [
            ["_TZ3000_upgcbody", true],
            ["_TZ3000_ocjlo4ea", false],
        ] as const) {
            const {definition, device} = await batteryConverter(manufacturerName);
            const endpoint = device.getEndpoint(1);
            await definition?.configure?.(device, endpoint);

            expect(endpoint.configureReporting).toHaveBeenCalledWith(
                "genPowerCfg",
                expect.arrayContaining([expect.objectContaining({attribute: "batteryPercentageRemaining"})]),
            );

            const voltageCall = expect.arrayContaining([expect.objectContaining({attribute: "batteryVoltage"})]);
            if (expectVoltage) {
                expect(endpoint.configureReporting).toHaveBeenCalledWith("genPowerCfg", voltageCall);
            } else {
                expect(endpoint.configureReporting).not.toHaveBeenCalledWith("genPowerCfg", voltageCall);
            }
        }
    });

    it("exposes battery voltage for the affected fingerprint", async () => {
        const {definition, device} = await batteryConverter("_TZ3000_upgcbody");
        const exposes = typeof definition?.exposes === "function" ? definition.exposes(device, {}) : definition?.exposes;
        expect(exposes?.map((expose) => expose.property)).toContain("voltage");
    });
});
