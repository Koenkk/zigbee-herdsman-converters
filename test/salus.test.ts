import {describe, expect, it, vi} from "vitest";
import {findByDevice} from "../src/index";
import type {Definition, Tz, Zh} from "../src/lib/types";
import {mockDevice} from "./utils";

const cluster = "manuSpecificSalusIt600";
const factorySettings = "720701000001050040500000000104002700100006003500050040000500010000000101800000000dfe000000000100";

async function thermostat(modelID = "SQ610RFNH") {
    const device = mockDevice({modelID, endpoints: [{ID: 9}]}, "EndDevice");
    const definition = await findByDevice(device);
    expect(definition.model).toBe("SQ610RFNH");
    return {device, definition, endpoint: device.getEndpoint(9)};
}

async function receive(definition: Definition, endpoint: Zh.Endpoint, type: string, payload: Buffer) {
    const device = endpoint.getDevice();
    const converters = definition.fromZigbee.filter((converter) => converter.cluster === cluster && converter.type.includes(type));
    const result = {};
    for (const converter of converters) {
        Object.assign(
            result,
            await converter.convert(
                definition,
                {data: {payload}, endpoint, device, meta: {rawData: Buffer.alloc(0)}, groupID: 0, type, cluster, linkquality: 0},
                () => {},
                {},
                {device, state: {}, deviceExposesChanged: () => {}},
            ),
        );
    }
    return result;
}

function meta(definition: Definition, device: Zh.Device): Tz.Meta {
    return {
        device,
        mapped: definition,
        message: {},
        options: {},
        state: {},
        endpoint_name: undefined,
        publish: () => {},
        deviceExposesChanged: () => {},
    };
}

describe("Salus iT600", () => {
    it.each(["SQ610RFNH", "SQ610RF"])("publishes the six %s settings from a thermostat record", async (modelID) => {
        const {definition, endpoint} = await thermostat(modelID);
        const record = Buffer.from(factorySettings, "hex");
        record[3] = 0x80;
        record[4] = 0x50;
        expect(await receive(definition, endpoint, "commandRecord", record)).toEqual({
            frost_setpoint: 5,
            temperature_offset: -0.5,
            heat_control: "itlc_ufh",
            min_heat_setpoint: 5,
            max_heat_setpoint: 35,
            display_resolution: 0.5,
        });
        expect(await receive(definition, endpoint, "commandRecord", record.subarray(0, 10))).toEqual({});
    });

    it.each(["applied", "rejected", "PIN protected"])("handles a thermostat setting write (%s)", async (outcome) => {
        const {device, definition, endpoint} = await thermostat();
        const set = definition.toZigbee.find((converter) => converter.key?.includes("temperature_offset"))?.convertSet;
        expect(set).toBeTypeOf("function");
        const record = Buffer.from(factorySettings, "hex");
        if (outcome === "PIN protected") record[41] = 0x10;
        const sent: string[] = [];
        vi.spyOn(endpoint, "commandResponse").mockImplementation(async (_cluster, _command, data) => {
            const {payload} = data as {payload: Buffer};
            const code = payload.toString("ascii", 1, 4);
            sent.push(payload.subarray(1).toString("hex"));
            if (code === "B11" && outcome === "applied") payload.copy(record, 3, 7, 9);
            await receive(definition, endpoint, "commandEcho", payload);
            if (code === "B74") await receive(definition, endpoint, "commandRecord", record);
        });

        const write = set(endpoint, "temperature_offset", -0.5, meta(definition, device));
        if (outcome === "PIN protected") {
            await expect(write).rejects.toThrow(/PIN/);
            expect(sent).toHaveLength(1);
            return;
        }
        if (outcome === "rejected") {
            await expect(write).rejects.toThrow(/did not apply temperature_offset/);
        } else {
            await write;
        }
        expect(sent.map((hex) => Buffer.from(hex, "hex").toString("ascii", 0, 3))).toEqual(["B74", "B11", "B74"]);
        expect(sent[1]).toBe("4231317201018050010500405000000001040027001000060035000500400005000100000001018000000001ff000000000100");
    });

    it("rejects an invalid display resolution before sending any command", async () => {
        const {device, definition, endpoint} = await thermostat();
        const set = definition.toZigbee.find((converter) => converter.key?.includes("display_resolution"))?.convertSet;
        const response = vi.spyOn(endpoint, "commandResponse").mockResolvedValue(undefined);
        await expect(set(endpoint, "display_resolution", 0.2, meta(definition, device))).rejects.toThrow(/display_resolution/);
        expect(response).not.toHaveBeenCalled();
    });

    it("keeps both changes when two settings are written concurrently", async () => {
        const {device, definition, endpoint} = await thermostat();
        const offsetConverter = definition.toZigbee.find((converter) => converter.key?.includes("temperature_offset"));
        const frostConverter = definition.toZigbee.find((converter) => converter.key?.includes("frost_setpoint"));
        expect(offsetConverter).not.toBe(frostConverter);
        const record = Buffer.from(factorySettings, "hex");
        const writes: Buffer[] = [];
        vi.spyOn(endpoint, "commandResponse").mockImplementation(async (_cluster, _command, data) => {
            const {payload} = data as {payload: Buffer};
            const code = payload.toString("ascii", 1, 4);
            if (code === "B11") {
                writes.push(payload.subarray(4));
                payload.copy(record, 3, 7, 12);
            }
            await receive(definition, endpoint, "commandEcho", payload);
            if (code === "B74") await receive(definition, endpoint, "commandRecord", record);
        });

        await Promise.all([
            offsetConverter.convertSet(endpoint, "temperature_offset", -0.5, meta(definition, device)),
            frostConverter.convertSet(endpoint, "frost_setpoint", 7, meta(definition, device)),
        ]);

        expect(writes).toHaveLength(2);
        expect(writes[1].subarray(3, 8).toString("hex")).toBe("8050010700");
    });

    it.each([
        ["", "Computime"],
        ["KL08RFNH", "computime"],
    ])("publishes occupied and empty KL08RF zones and requests the whole table on get (modelID %j, %s)", async (modelID, manufacturerName) => {
        const device = mockDevice({modelID, manufacturerName, endpoints: [{ID: 8, profileID: 260}]});
        const definition = await findByDevice(device);
        expect(definition.model).toBe("KL08RF");
        const endpoint = device.getEndpoint(8);
        vi.spyOn(device.constructor as typeof import("zigbee-herdsman/dist/controller/model").Device, "byNetworkAddress").mockReturnValue(undefined);
        const table = Buffer.from("00423730000000000008120100120200120300120100120400120500120600ffff00", "hex");
        expect(await receive(definition, endpoint, "commandEcho", table)).toMatchObject({zone_1: "0x1201", zone_7: "0x1206", zone_8: null});
        expect(await receive(definition, endpoint, "commandEcho", table.subarray(0, 33))).toEqual({});
        const get = definition.toZigbee.find((converter) => converter.key?.includes("zone_8"))?.convertGet;
        expect(get).toBeTypeOf("function");
        const response = vi.spyOn(endpoint, "commandResponse").mockResolvedValue(undefined);
        await get(endpoint, "zone_8", meta(definition, device));
        expect(response).toHaveBeenCalledOnce();
        expect((response.mock.calls[0][2] as {payload: Buffer}).payload.subarray(1).toString("hex")).toBe("4237307eaaaaa88000000078");
    });
});
