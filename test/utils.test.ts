import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import type {Device} from "zigbee-herdsman/dist/controller/model";
import type {Tz} from "../src/lib/types";
import {
    assertArray,
    assertString,
    batteryVoltageToPercentage,
    discoverAttributes,
    getClusterAttributeValue,
    getFromLookup,
    getFromLookupByValue,
    getSceneState,
    getTransition,
    hasAlreadyProcessedMessage,
    mapNumberRange,
    saveSceneState,
    toNumber,
} from "../src/lib/utils";
import {mockDevice} from "./utils";

describe("utils", () => {
    describe("discoverAttributes", () => {
        it("skips discovery when attributes are already discovered", async () => {
            const device = mockDevice({modelID: "test", endpoints: [{}]});
            const endpoint = device.endpoints[0];
            endpoint.saveClusterAttributeDiscovery("genPowerCfg", [{attrId: 0x0020, access: 0x04}], true);
            const discoverSpy = vi.spyOn(endpoint, "discoverAttributes");

            await discoverAttributes(endpoint, "genPowerCfg");

            expect(discoverSpy).not.toHaveBeenCalled();
        });

        it("discovers attributes with the requested options", async () => {
            const device = mockDevice({modelID: "test", endpoints: [{}]});
            const endpoint = device.endpoints[0];
            const discoverSpy = vi.spyOn(endpoint, "discoverAttributes").mockImplementation(() => {
                return Promise.resolve({batteryVoltage: {type: 0x20, access: 0x04}});
            });

            await discoverAttributes(endpoint, "genPowerCfg", true);

            expect(discoverSpy).toHaveBeenCalledWith("genPowerCfg", true, {
                sendPolicy: "immediate",
                disableRecovery: true,
                disableDefaultResponse: true,
            });
        });

        it("swallows discovery errors", async () => {
            const device = mockDevice({modelID: "test", endpoints: [{}]});
            const endpoint = device.endpoints[0];
            vi.spyOn(endpoint, "discoverAttributes").mockRejectedValue(new Error("discovery failed"));

            await expect(discoverAttributes(endpoint, "genPowerCfg")).resolves.toBeUndefined();
        });
    });

    describe("getClusterAttributeValue", () => {
        it("returns a cached attribute value without reading", async () => {
            const device = mockDevice({
                modelID: "test",
                endpoints: [{attributes: {genPowerCfg: {attributes: {batteryVoltage: 30}}}}],
            });
            const endpoint = device.endpoints[0];

            await expect(getClusterAttributeValue(endpoint, "genPowerCfg", "batteryVoltage", 0)).resolves.toBe(30);
            expect(endpoint.read).not.toHaveBeenCalled();
        });

        it("reads an attribute that is not cached", async () => {
            const device = mockDevice({
                modelID: "test",
                endpoints: [{read: vi.fn(async () => ({batteryVoltage: 27}))}],
            });
            const endpoint = device.endpoints[0];

            await expect(getClusterAttributeValue(endpoint, "genPowerCfg", "batteryVoltage", 0)).resolves.toBe(27);
            expect(endpoint.read).toHaveBeenCalledWith("genPowerCfg", ["batteryVoltage"], {
                sendPolicy: "immediate",
                disableRecovery: true,
            });
        });

        it("returns the fallback when discovery confirms the attribute is unsupported", async () => {
            const device = mockDevice({modelID: "test", endpoints: [{}]});
            const endpoint = device.endpoints[0];
            endpoint.saveClusterAttributeDiscovery("genPowerCfg", [{attrId: 0x0021, access: 0x04}], true);

            await expect(getClusterAttributeValue(endpoint, "genPowerCfg", "batteryVoltage", 0)).resolves.toBe(0);
            expect(endpoint.read).not.toHaveBeenCalled();
        });

        it("returns the fallback when reading the attribute fails", async () => {
            const device = mockDevice({
                modelID: "test",
                endpoints: [{read: vi.fn(async () => Promise.reject(new Error("read failed")))}],
            });
            const endpoint = device.endpoints[0];

            await expect(getClusterAttributeValue(endpoint, "genPowerCfg", "batteryVoltage", 0)).resolves.toBe(0);
        });
    });

    describe("mapNumberRange", () => {
        it("should map value (0..100)->(0..200)", () => {
            expect(mapNumberRange(50, 0, 100, 0, 200)).toEqual(100);
        });
        it("should map value (100..200)->(300..400)", () => {
            expect(mapNumberRange(150, 100, 200, 300, 400)).toEqual(350);
        });
        it("should clamp value (0..100)->(0..200) outside range", () => {
            expect(mapNumberRange(200, 0, 100, 0, 200)).toEqual(200);
            expect(mapNumberRange(-10, 0, 100, 0, 200)).toEqual(0);
        });
        it("should clamp value for inverted source range (370..153)->(0..1000)", () => {
            expect(mapNumberRange(400, 370, 153, 0, 1000)).toEqual(0);
            expect(mapNumberRange(100, 370, 153, 0, 1000)).toEqual(1000);
        });
        it("should map value (0..100)->(100..0)", () => {
            expect(mapNumberRange(20, 0, 100, 100, 0)).toEqual(80);
        });
        it("should map value (100..200)->(200..100)", () => {
            expect(mapNumberRange(120, 100, 200, 200, 100)).toEqual(180);
        });
        it("should round to specified precision", () => {
            expect(mapNumberRange(3.14, 0, 10, 0, 100, 1)).toEqual(31.4);
        });
    });

    describe("getTransition", () => {
        let entity: Device;
        let key: string;
        let meta: Tz.Meta;

        beforeEach(() => {
            entity = mockDevice({modelID: "abcd", manufacturerID: 4476, endpoints: [{}]});
            key = "brightness";
            // @ts-expect-error minimal mock
            meta = {
                options: {},
                message: {},
            };
        });

        it("should return {time: 0, specified: false} if manufacturerID is 4476 and key is brightness and message has color or color_temp", () => {
            meta.message = {
                color: "red",
            };

            const result = getTransition(entity.endpoints[0], key, meta);

            expect(result).toEqual({time: 0, specified: false});
        });

        it("should return {time: 0, specified: false} if manufacturerID is 4476 and key is brightness and message has color_temp", () => {
            meta.message = {
                color_temp: 3000,
            };

            const result = getTransition(entity.endpoints[0], key, meta);

            expect(result).toEqual({time: 0, specified: false});
        });

        it("should return {time: 0, specified: false} if options.transition is an empty string", () => {
            meta.options = {
                transition: "",
            };

            const result = getTransition(entity.endpoints[0], key, meta);

            expect(result).toEqual({time: 0, specified: false});
        });

        it("should return {time: 0, specified: false} if options.transition is not specified", () => {
            const result = getTransition(entity.endpoints[0], key, meta);

            expect(result).toEqual({time: 0, specified: false});
        });

        it("should return {time: 100, specified: true} if message.transition is specified", () => {
            meta.message = {
                transition: 10,
            };

            const result = getTransition(entity.endpoints[0], key, meta);

            expect(result).toEqual({time: 100, specified: true});
        });

        it("should return {time: 200, specified: true} if options.transition is specified", () => {
            meta.options = {
                transition: 20,
            };

            const result = getTransition(entity.endpoints[0], key, meta);

            expect(result).toEqual({time: 200, specified: true});
        });

        it("should return {time: 0, specified: false} if neither message.transition nor options.transition is specified", () => {
            const result = getTransition(entity.endpoints[0], key, meta);

            expect(result).toEqual({time: 0, specified: false});
        });
    });

    describe("batteryVoltageToPercentage", () => {
        it("gets linear", () => {
            expect(batteryVoltageToPercentage(2760, {min: 2500, max: 3000})).toStrictEqual(52);
            expect(batteryVoltageToPercentage(3100, {min: 2500, max: 3000})).toStrictEqual(100);
            expect(batteryVoltageToPercentage(2400, {min: 2500, max: 3000})).toStrictEqual(0);
        });

        it("gets linear with offset", () => {
            expect(batteryVoltageToPercentage(3045, {min: 2900, max: 4100, vOffset: 1000})).toStrictEqual(95);
            expect(batteryVoltageToPercentage(3145, {min: 2900, max: 4100, vOffset: 1000})).toStrictEqual(100);
            expect(batteryVoltageToPercentage(1800, {min: 2900, max: 4100, vOffset: 1000})).toStrictEqual(0);
        });

        it("gets non-linear", () => {
            expect(batteryVoltageToPercentage(2300, "3V_2100")).toStrictEqual(4);
            expect(batteryVoltageToPercentage(3000, "3V_2100")).toStrictEqual(100);
            expect(batteryVoltageToPercentage(2000, "3V_2100")).toStrictEqual(0);

            expect(batteryVoltageToPercentage(2300, "3V_1500_2800")).toStrictEqual(74);
            expect(batteryVoltageToPercentage(3000, "3V_1500_2800")).toStrictEqual(100);
            expect(batteryVoltageToPercentage(1400, "3V_1500_2800")).toStrictEqual(0);
        });
    });

    it("toNumber", () => {
        expect(toNumber("1")).toBe(1);
        expect(toNumber(5)).toBe(5);
        expect(() => toNumber("notanumber")).toThrowError("Value is not a number, got string (notanumber)");
        expect(toNumber("0")).toBe(0);
        expect(toNumber(0)).toBe(0);
        expect(() => toNumber("")).toThrowError("Value is not a number, got string ()");
    });

    it("assertString/assertArray report null and undefined instead of crashing", () => {
        expect(() => assertString(null, "preset")).toThrowError("'preset' is not a string, got object (null)");
        expect(() => assertString(undefined, "preset")).toThrowError("'preset' is not a string, got undefined (undefined)");
        expect(() => assertArray(null, "schedule")).toThrowError("'schedule' is not an array, got object (null)");
        expect(() => assertArray(undefined)).toThrowError("Value is not an array, got undefined (undefined)");
        expect(() => assertString("on", "preset")).not.toThrow();
        expect(() => assertArray([], "schedule")).not.toThrow();
    });

    describe("getFromLookup", () => {
        describe("string keys", () => {
            it("should match with case insensitive lookup (lowercase key)", () => {
                expect(getFromLookup("OFF", {off: 0, on: 1, previous: 2})).toStrictEqual(0);
            });

            it("should match with case insensitive lookup (mixed case key)", () => {
                expect(getFromLookup("On", {off: 0, on: 1, previous: 2})).toStrictEqual(1);
            });

            it("should match with case insensitive lookup (uppercase key)", () => {
                expect(getFromLookup("previous", {OFF: 0, ON: 1, PREVIOUS: 2})).toStrictEqual(2);
            });
        });

        describe("number keys", () => {
            it("should match numeric key", () => {
                expect(getFromLookup(1, {0: "OFF", 1: "on"})).toStrictEqual("on");
            });
        });

        describe("boolean keys", () => {
            it("should match true with exact match", () => {
                expect(getFromLookup(true, {true: "enabled", false: "disabled"}, undefined, true)).toStrictEqual("enabled");
            });

            it("should match false with exact match", () => {
                expect(getFromLookup(false, {true: "enabled", false: "disabled"}, undefined, true)).toStrictEqual("disabled");
            });

            it("should match true with case insensitive lookup", () => {
                expect(getFromLookup(true, {TRUE: "yes", FALSE: "no"}, undefined, true)).toStrictEqual("yes");
            });

            it("should throw when keyIsBool is true but key is not boolean", () => {
                expect(() => getFromLookup("true", {true: "enabled", false: "disabled"}, undefined, true)).toThrowError(
                    "Expected boolean, got: string",
                );
                expect(() => getFromLookup(1, {true: "enabled", false: "disabled"}, undefined, true)).toThrowError("Expected boolean, got: number");
            });
        });

        describe("invalid key types", () => {
            it("should throw when key is not string or number", () => {
                expect(() => getFromLookup(null, {off: 0, on: 1})).toThrowError("Expected string or number, got: object");
                expect(() => getFromLookup(undefined, {off: 0, on: 1})).toThrowError("Expected string or number, got: undefined");
                expect(() => getFromLookup({}, {off: 0, on: 1})).toThrowError("Expected string or number, got: object");
            });
        });

        describe("key not found", () => {
            it("should throw when key not found and no default provided", () => {
                expect(() => getFromLookup("unknown", {off: 0, on: 1})).toThrowError("Key 'unknown' not found in: [off, on]");
                expect(() => getFromLookup(99, {0: "OFF", 1: "on"})).toThrowError("Key '99' not found in: [0, 1]");
                expect(() => getFromLookup(false, {true: "yes"}, undefined, true)).toThrowError("Key 'false' not found in: [true]");
            });

            it("should return default value when key not found and default provided", () => {
                expect(getFromLookup("unknown", {off: 0, on: 1}, 99)).toStrictEqual(99);
                expect(getFromLookup(99, {0: "OFF", 1: "on"}, "default")).toStrictEqual("default");
                expect(getFromLookup(false, {true: "yes"}, "no", true)).toStrictEqual("no");
            });
        });
    });

    describe("getFromLookupByValue", () => {
        describe("value found", () => {
            it("should return key when value matches", () => {
                expect(getFromLookupByValue(0, {off: 0, on: 1})).toStrictEqual("off");
                expect(getFromLookupByValue(1, {off: 0, on: 1})).toStrictEqual("on");
                expect(getFromLookupByValue("enabled", {mode_a: "enabled", mode_b: "disabled"})).toStrictEqual("mode_a");
            });
        });

        describe("value not found", () => {
            it("should throw when value not found and no default provided", () => {
                expect(() => getFromLookupByValue(99, {off: 0, on: 1})).toThrowError("Expected one of: 0, 1, got: '99'");
                expect(() => getFromLookupByValue("unknown", {mode_a: "enabled", mode_b: "disabled"})).toThrowError(
                    "Expected one of: enabled, disabled, got: 'unknown'",
                );
            });

            it("should return default value when value not found and default provided", () => {
                expect(getFromLookupByValue(99, {off: 0, on: 1}, "default_key")).toStrictEqual("default_key");
                expect(getFromLookupByValue("unknown", {mode_a: "enabled", mode_b: "disabled"}, "fallback")).toStrictEqual("fallback");
            });
        });

        describe("multiple keys with same value", () => {
            it("should return first matching key", () => {
                expect(getFromLookupByValue("same", {first: "same", second: "same", third: "different"})).toStrictEqual("first");
            });
        });
    });

    describe("hasAlreadyProcessedMessage", () => {
        afterEach(() => {
            vi.useRealTimers();
        });

        // The transaction store is module-global, each test uses its own device.
        let deviceCounter = 0;
        const nextAddr = () => `0x000000dedup${(deviceCounter++).toString().padStart(4, "0")}`;
        const makeMsg = (seq: number, ieeeAddr: string) =>
            ({
                meta: {zclTransactionSequenceNumber: seq},
                device: {ieeeAddr},
                endpoint: {ID: 1},
            }) as never;
        const model = {meta: {}} as never;

        it("detects a duplicate transaction within the dedup window", () => {
            const msg = makeMsg(41, nextAddr());
            expect(hasAlreadyProcessedMessage(msg, model)).toBe(false);
            expect(hasAlreadyProcessedMessage(msg, model)).toBe(true);
        });

        it("keeps the last 5 transactions, which can arrive out of order", () => {
            const addr = nextAddr();
            for (const seq of [1, 2, 3, 4, 5, 6]) {
                expect(hasAlreadyProcessedMessage(makeMsg(seq, addr), model)).toBe(false);
            }
            // seq 1 was evicted from the store, seq 6 is still cached
            expect(hasAlreadyProcessedMessage(makeMsg(1, addr), model)).toBe(false);
            expect(hasAlreadyProcessedMessage(makeMsg(6, addr), model)).toBe(true);
        });

        it("accepts a transaction number reused after the dedup window expires", () => {
            vi.useFakeTimers();
            const msg = makeMsg(41, nextAddr());
            expect(hasAlreadyProcessedMessage(msg, model)).toBe(false);
            vi.advanceTimersByTime(10_001);
            expect(hasAlreadyProcessedMessage(msg, model)).toBe(false);
            // a resend inside the new window is still a duplicate
            expect(hasAlreadyProcessedMessage(msg, model)).toBe(true);
        });

        it("does not deduplicate when the model sets publishDuplicateTransaction", () => {
            const msg = makeMsg(7, nextAddr());
            const dupModel = {meta: {publishDuplicateTransaction: true}} as never;
            expect(hasAlreadyProcessedMessage(msg, dupModel)).toBe(false);
            expect(hasAlreadyProcessedMessage(msg, dupModel)).toBe(false);
        });

        it("detects duplicates within a custom TTL and expires after it", () => {
            vi.useFakeTimers();
            const msg = makeMsg(41, nextAddr());
            expect(hasAlreadyProcessedMessage(msg, model, undefined, undefined, 600_000)).toBe(false);
            vi.advanceTimersByTime(200_000);
            expect(hasAlreadyProcessedMessage(msg, model, undefined, undefined, 600_000)).toBe(true);
            vi.advanceTimersByTime(400_001);
            expect(hasAlreadyProcessedMessage(msg, model, undefined, undefined, 600_000)).toBe(false);
        });
    });

    describe("saveSceneState", () => {
        it("saves only attributes supported by the endpoint clusters", () => {
            const dimmerDevice = mockDevice({
                modelID: "dimmer",
                endpoints: [{inputClusters: ["genBasic", "genOnOff", "genLevelCtrl"], meta: {}}],
            });
            const colorDevice = mockDevice({
                modelID: "color_bulb",
                endpoints: [{inputClusters: ["genBasic", "genOnOff", "genLevelCtrl", "lightingColorCtrl"], meta: {}}],
            });
            vi.spyOn(dimmerDevice.endpoints[0], "save").mockImplementation(() => {});
            vi.spyOn(colorDevice.endpoints[0], "save").mockImplementation(() => {});
            const scenePayload = {
                state: "ON",
                brightness: 102,
                color_temp: 181,
                color_mode: "color_temp",
                color: {x: 0.3, y: 0.3},
            };

            saveSceneState(dimmerDevice.endpoints[0], 99, 99, scenePayload, "Mixed");
            saveSceneState(colorDevice.endpoints[0], 99, 99, scenePayload, "Mixed");

            expect(dimmerDevice.endpoints[0].meta.scenes["99_99"]).toStrictEqual({
                name: "Mixed",
                state: {state: "ON", brightness: 102},
            });
            expect(colorDevice.endpoints[0].meta.scenes["99_99"]).toStrictEqual({
                name: "Mixed",
                state: scenePayload,
            });
        });

        it("saves only on/off state for switch endpoints without level or color clusters", () => {
            const switchDevice = mockDevice({
                modelID: "switch",
                endpoints: [{inputClusters: ["genBasic", "genOnOff"], meta: {}}],
            });
            vi.spyOn(switchDevice.endpoints[0], "save").mockImplementation(() => {});

            saveSceneState(switchDevice.endpoints[0], 1, 2, {state: "ON", brightness: 200, color_temp: 300}, "SwitchOnly");

            expect(switchDevice.endpoints[0].meta.scenes["1_2"]).toStrictEqual({
                name: "SwitchOnly",
                state: {state: "ON"},
            });
        });
    });

    describe("getSceneState", () => {
        it("returns a clone so recall mutations do not modify stored scene metadata", () => {
            const dimmerDevice = mockDevice({
                modelID: "dimmer",
                endpoints: [
                    {
                        inputClusters: ["genBasic", "genOnOff", "genLevelCtrl"],
                        meta: {scenes: {"99_99": {name: "Mixed", state: {state: "ON", brightness: 102}}}},
                    },
                ],
            });

            const recalled = getSceneState(dimmerDevice.endpoints[0], 99, 99);
            expect(recalled).toStrictEqual({state: "ON", brightness: 102});

            Object.assign(recalled, {color_temp: 180, color_mode: "color_temp"});

            expect(dimmerDevice.endpoints[0].meta.scenes["99_99"].state).toStrictEqual({state: "ON", brightness: 102});
        });
    });
});
