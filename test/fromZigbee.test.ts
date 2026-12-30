import {describe, expect, it} from "vitest";
import {definitions as develcoDefinitions} from "../src/devices/develco";
import {findByDevice, fromZigbee} from "../src/index";
import {mockDevice} from "./utils";

describe("converters/fromZigbee", () => {
    const zhemi101Definition = develcoDefinitions.find((definition) => definition.model === "ZHEMI101");
    const zhemi101MeteringConverter = zhemi101Definition?.fromZigbee?.find((converter) => converter.cluster === "seMetering");

    it("Message with no properties does not error converting battery percentages", () => {
        const payload = fromZigbee.battery.convert(
            // @ts-expect-error mock
            {
                meta: {},
            },
            {data: {}, endpoint: null, device: null, meta: null, groupID: null, type: "attributeReport", cluster: "genPowerCfg", linkquality: 0},
            null,
            {},
            {
                meta: {},
            }.meta,
        );
        expect(payload).toStrictEqual({});
    });

    it("Device specifying voltageToPercentage ignores reported percentage", () => {
        const payload = fromZigbee.battery.convert(
            // @ts-expect-error mock
            {
                meta: {
                    battery: {
                        voltageToPercentage: "3V_1500_2800",
                    },
                },
            },
            {
                data: {
                    batteryVoltage: 27,
                    batteryPercentageRemaining: 2,
                },
                endpoint: null,
                device: null,
                meta: null,
                groupID: null,
                type: "attributeReport",
                cluster: "genPowerCfg",
                linkquality: 0,
            },
            null,
            {},
            {
                meta: {},
            }.meta,
        );
        expect(payload).toStrictEqual({
            battery: 98,
            voltage: 2700,
        });
    });

    it("ZHEMI101 converts electricity instantaneous demand to W", () => {
        const device = mockDevice({
            modelID: "ZHEMI101",
            endpoints: [
                {
                    ID: 2,
                    attributes: {seMetering: {attributes: {unitOfMeasure: 0, multiplier: 1, divisor: 1000, meteringDeviceType: 0}}},
                },
            ],
        });
        const endpoint = device.getEndpoint(2);

        const payload = zhemi101MeteringConverter?.convert(
            // @ts-expect-error minimal model
            zhemi101Definition,
            {
                data: {instantaneousDemand: 280},
                endpoint,
                device,
                meta: {rawData: Buffer.from([])},
                groupID: 0,
                type: "attributeReport",
                cluster: "seMetering",
                linkquality: 0,
            },
            null,
            {},
            {state: {interface_mode: "electricity", unit_of_measure: 0, metering_device_type: 0, multiplier: 1, divisor: 1000}},
        );

        expect(payload).toStrictEqual({power: 280});
    });

    it("ZHEMI101 republishes missing metering metadata from stale null state", () => {
        const device = mockDevice({
            ieeeAddr: "0x0000000000000003",
            modelID: "ZHEMI101",
            endpoints: [
                {
                    ID: 2,
                    attributes: {seMetering: {attributes: {unitOfMeasure: 0, multiplier: 1, divisor: 1000, meteringDeviceType: 0}}},
                },
            ],
        });
        const endpoint = device.getEndpoint(2);

        const payload = zhemi101MeteringConverter?.convert(
            // @ts-expect-error minimal model
            zhemi101Definition,
            {
                data: {instantaneousDemand: 280},
                endpoint,
                device,
                meta: {rawData: Buffer.from([])},
                groupID: 0,
                type: "attributeReport",
                cluster: "seMetering",
                linkquality: 0,
            },
            null,
            {},
            {
                state: {
                    interface_mode: "electricity",
                    unit_of_measure: null,
                    metering_device_type: null,
                    multiplier: null,
                    divisor: null,
                },
            },
        );

        expect(payload).toStrictEqual({
            divisor: 1000,
            metering_device_type: 0,
            multiplier: 1,
            power: 280,
            unit_of_measure: 0,
        });
    });

    it("ZHEMI101 keeps gas and water instantaneous demand in m3/h", () => {
        for (const [interfaceMode, property] of [
            ["gas", "flow"],
            ["water", "flow"],
        ] as const) {
            const device = mockDevice({
                ieeeAddr: interfaceMode === "gas" ? "0x0000000000000001" : "0x0000000000000002",
                modelID: "ZHEMI101",
                endpoints: [
                    {
                        ID: 2,
                        attributes: {
                            seMetering: {
                                attributes: {unitOfMeasure: 1, multiplier: 1, divisor: 1000, meteringDeviceType: interfaceMode === "gas" ? 1 : 2},
                            },
                        },
                    },
                ],
            });
            const endpoint = device.getEndpoint(2);

            const payload = zhemi101MeteringConverter?.convert(
                // @ts-expect-error minimal model
                zhemi101Definition,
                {
                    data: {instantaneousDemand: 280},
                    endpoint,
                    device,
                    meta: {rawData: Buffer.from([])},
                    groupID: 0,
                    type: "attributeReport",
                    cluster: "seMetering",
                    linkquality: 0,
                },
                null,
                {},
                {
                    state: {
                        interface_mode: interfaceMode,
                        unit_of_measure: 1,
                        metering_device_type: interfaceMode === "gas" ? 1 : 2,
                        multiplier: 1,
                        divisor: 1000,
                    },
                },
            );

            expect(payload).toStrictEqual({[property]: 0.28});
        }
    });

    it("Device uses reported percentage", () => {
        const payload = fromZigbee.battery.convert(
            // @ts-expect-error mock
            {
                meta: {},
            },
            {
                data: {
                    batteryVoltage: 27,
                    batteryPercentageRemaining: 2,
                },
                endpoint: null,
                device: null,
                meta: null,
                groupID: null,
                type: "attributeReport",
                cluster: "genPowerCfg",
                linkquality: 0,
            },
            null,
            {},
            {
                meta: {},
            }.meta,
        );
        expect(payload).toStrictEqual({
            battery: 1,
            voltage: 2700,
        });
    });

    it("XHS2-UE uses voltage curve (3V_2100) instead of stale reported battery percentage", async () => {
        const definition = await findByDevice(mockDevice({modelID: "URC4460BC0-X-R", endpoints: []}));

        // batteryVoltage 29 (2900mV) → 42% on the 3V_2100 curve.
        // batteryPercentageRemaining 54 → 27% (÷2). The two paths diverge,
        // so the expected value proves which one won.
        const payload = fromZigbee.battery.convert(
            definition,
            {
                data: {
                    batteryVoltage: 29,
                    batteryPercentageRemaining: 54,
                },
                endpoint: null,
                device: null,
                meta: null,
                groupID: null,
                type: "attributeReport",
                cluster: "genPowerCfg",
                linkquality: 0,
            },
            null,
            {},
            {
                meta: {},
            }.meta,
        );

        expect(payload).toStrictEqual({
            battery: 42,
            voltage: 2900,
        });
    });

    describe("cover_position_tilt", () => {
        const makeMsg = (data: Record<string, number>) => ({
            data,
            endpoint: null,
            device: null,
            meta: null,
            groupID: null,
            type: "attributeReport" as const,
            cluster: "closuresWindowCovering" as const,
            linkquality: 0,
        });

        // biome-ignore lint/suspicious/noExplicitAny: test helper
        const convert = (data: Record<string, number>, modelMeta: Record<string, unknown>, options: Record<string, any>) =>
            fromZigbee.cover_position_tilt.convert(
                // @ts-expect-error mock
                {meta: modelMeta},
                makeMsg(data),
                null,
                options,
                {meta: {}},
            );

        it("converts a fully-open lift percentage using the default (non-inverted) convention", () => {
            const payload = convert({currentPositionLiftPercentage: 0}, {}, {});
            expect(payload).toStrictEqual({position: 100, state: "OPEN"});
        });

        it("converts a fully-closed lift percentage using the default convention", () => {
            const payload = convert({currentPositionLiftPercentage: 100}, {}, {});
            expect(payload).toStrictEqual({position: 0, state: "CLOSE"});
        });

        it("invert_cover flips both position and state together", () => {
            const payload = convert({currentPositionLiftPercentage: 100}, {}, {invert_cover: true});
            expect(payload).toStrictEqual({position: 100, state: "OPEN"});
        });

        it("device-level coverInverted meta alone preserves pre-existing behaviour", () => {
            const payload = convert({currentPositionLiftPercentage: 100}, {coverInverted: true}, {});
            expect(payload).toStrictEqual({position: 100, state: "OPEN"});
        });

        it("invert_cover on a coverInverted device cancels back to the non-inverted combination", () => {
            const payload = convert({currentPositionLiftPercentage: 100}, {coverInverted: true}, {invert_cover: true});
            expect(payload).toStrictEqual({position: 0, state: "CLOSE"});
        });

        it("derives state from tilt when coverStateFromTilt is set", () => {
            const payload = convert({currentPositionTiltPercentage: 0}, {coverStateFromTilt: true}, {});
            expect(payload).toStrictEqual({tilt: 100, state: "OPEN"});
        });

        it("invert_cover flips tilt-derived state too", () => {
            const payload = convert({currentPositionTiltPercentage: 0}, {coverStateFromTilt: true}, {invert_cover: true});
            expect(payload).toStrictEqual({tilt: 0, state: "CLOSE"});
        });

        it("decodes cover_mode bits", () => {
            const payload = convert({windowCoveringMode: 0b1011}, {}, {});
            expect(payload).toStrictEqual({
                cover_mode: {reversed: true, calibration: true, maintenance: false, led: true},
            });
        });
    });

    describe("command_step_color_temperature", () => {
        const makeMsg = (stepmode: number, stepsize: number, transtime?: number) => ({
            data: {stepmode, stepsize, ...(transtime !== undefined ? {transtime} : {})},
            endpoint: {ID: 1},
            device: {ieeeAddr: "0x00158d0000000000"},
            meta: {zclTransactionSequenceNumber: 1},
            groupID: null,
            type: "commandStepColorTemp" as const,
            cluster: "lightingColorCtrl" as const,
            linkquality: 0,
        });

        it("emits positive action_color_temperature_delta when stepping up", () => {
            const payload = fromZigbee.command_step_color_temperature.convert(
                // @ts-expect-error mock
                {meta: {publishDuplicateTransaction: true}},
                makeMsg(1, 5, 100),
                null,
                {},
                {meta: {}},
            );
            expect(payload.action).toBe("color_temperature_step_up");
            expect(payload.action_step_size).toBe(5);
            expect(payload.action_color_temperature_delta).toBe(5);
            expect(payload.action_transition_time).toBe(10);
        });

        it("emits negative action_color_temperature_delta when stepping down", () => {
            const payload = fromZigbee.command_step_color_temperature.convert(
                // @ts-expect-error mock
                {meta: {publishDuplicateTransaction: true}},
                makeMsg(0, 10, 50),
                null,
                {},
                {meta: {}},
            );
            expect(payload.action).toBe("color_temperature_step_down");
            expect(payload.action_step_size).toBe(10);
            expect(payload.action_color_temperature_delta).toBe(-10);
            expect(payload.action_transition_time).toBe(5);
        });

        it("does not include action_transition_time when transtime is undefined", () => {
            const payload = fromZigbee.command_step_color_temperature.convert(
                // @ts-expect-error mock
                {meta: {publishDuplicateTransaction: true}},
                makeMsg(1, 3),
                null,
                {},
                {meta: {}},
            );
            expect(payload.action_color_temperature_delta).toBe(3);
            expect(payload.action_transition_time).toBeUndefined();
        });
    });

    describe("co2", () => {
        it("rounds single-precision measuredValue without losing 1 ppm to floor", () => {
            for (const ppm of [301, 415, 1000, 2500]) {
                const payload = fromZigbee.co2.convert(
                    // @ts-expect-error mock
                    {},
                    {data: {measuredValue: Math.fround(ppm / 1000000)}},
                    null,
                    {},
                    {meta: {}},
                );
                expect(payload).toEqual({co2: ppm});
            }
        });
    });

    describe("cover_position_tilt", () => {
        const convert = (currentPositionLiftPercentage: number, options: Record<string, unknown> = {}) =>
            fromZigbee.cover_position_tilt.convert(
                // @ts-expect-error mock
                {meta: {}},
                {
                    data: {currentPositionLiftPercentage},
                    endpoint: null,
                    device: null,
                    meta: null,
                    groupID: 0,
                    type: "attributeReport",
                    cluster: "closuresWindowCovering",
                    linkquality: 0,
                },
                null,
                options,
                {state: {}, device: null, deviceExposesChanged: () => {}},
            );

        it("keeps standard 0-100 mapping when cover_position_min/max are unset", () => {
            expect(convert(100)).toStrictEqual({position: 0, state: "CLOSE"});
            expect(convert(0)).toStrictEqual({position: 100, state: "OPEN"});
            expect(convert(50)).toStrictEqual({position: 50, state: "OPEN"});
        });

        it("rescales and clamps reported position when cover_position_min/max are set", () => {
            const opts = {cover_position_min: 1, cover_position_max: 98};
            expect(convert(99, opts)).toStrictEqual({position: 0, state: "CLOSE"});
            expect(convert(100, opts)).toStrictEqual({position: 0, state: "CLOSE"});
            expect(convert(2, opts)).toStrictEqual({position: 100, state: "OPEN"});
            expect(convert(0, opts)).toStrictEqual({position: 100, state: "OPEN"});
            expect(convert(50, opts)).toStrictEqual({position: 51, state: "OPEN"});
        });

        it("applies cover_position_min/max after invert_cover", () => {
            const opts = {invert_cover: true, cover_position_min: 2, cover_position_max: 99};
            expect(convert(2, opts)).toStrictEqual({position: 0, state: "CLOSE"});
            expect(convert(99, opts)).toStrictEqual({position: 100, state: "OPEN"});
        });
    });
});
