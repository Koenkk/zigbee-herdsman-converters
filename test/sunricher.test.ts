import {describe, expect, it} from "vitest";
import {findByDevice} from "../src/index";
import type {KeyValueAny} from "../src/lib/types";
import {mockDevice} from "./utils";

describe("Sunricher SR-ZG9092A", () => {
    it.each([
        {key: "lcd_brightness", attrId: 0x1000, raw: 1, value: "mid"},
        {key: "button_vibration_level", attrId: 0x1001, raw: 1, value: "low"},
        {key: "display_auto_off_enabled", attrId: 0x100b, raw: 0, value: "disabled"},
    ])("reads and publishes $key using the registered cluster", async ({key, attrId, raw, value}) => {
        const device = mockDevice({modelID: "ROB_200-040-0", endpoints: [{ID: 1, inputClusters: ["hvacThermostat"]}]});
        const coordinator = mockDevice({modelID: "coordinator", endpoints: [{ID: 1}]}).getEndpoint(1);
        const endpoint = device.getEndpoint(1);
        const definition = await findByDevice(device);
        await definition.configure(device, coordinator, definition);
        const attributes = Object.values(device.customClusters.hvacThermostat.attributes);

        const meta: KeyValueAny = {device, mapped: definition, message: {}, options: {}, state: {}};
        const toZigbee = definition.toZigbee.find((c) => c.key?.includes(key));
        // @ts-expect-error partial meta
        await toZigbee.convertGet(endpoint, key, meta);
        const [, requested] = (endpoint.read as unknown as {mock: {lastCall: [string, string[]]}}).mock.lastCall;
        expect(requested.map((name) => attributes.find((a) => a.name === name)?.ID)).toStrictEqual([attrId]);

        const data = {[attributes.find((a) => a.ID === attrId).name]: raw};
        const published: KeyValueAny = {};
        for (const converter of definition.fromZigbee.filter((c) => c.cluster === "hvacThermostat")) {
            const msg = {data, endpoint, device, meta: {}, groupID: 0, type: "attributeReport", cluster: "hvacThermostat", linkquality: 0};
            // @ts-expect-error partial message
            Object.assign(published, await converter.convert(definition, msg, () => {}, {}, meta));
        }
        expect(published).toStrictEqual({[key]: value});
    });
});
