import {Zcl} from "zigbee-herdsman";

import * as exposes from "../lib/exposes";
import * as m from "../lib/modernExtend";
import * as reporting from "../lib/reporting";
import type {DefinitionWithExtend, Fz, KeyValue, ModernExtend} from "../lib/types";
import * as utils from "../lib/utils";

const e = exposes.presets;
const ea = exposes.access;

// EP10: flow, temperature, battery, leak, signal diagnostics. EP11: volume, empty pipe
const EP_FLOW = 10;
const EP_VOLUME = 11;

interface NauboDiagnostics {
    attributes: {amplitude: number; gain: number; quality: number};
    commands: never;
    commandResponses: never;
}

const fzLocal = {
    analog_input: {
        cluster: "genAnalogInput",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            if (msg.data.presentValue === undefined) return;
            const value = utils.precisionRound(msg.data.presentValue, 3);
            if (msg.endpoint.ID === EP_FLOW) return {flow: value};
            if (msg.endpoint.ID === EP_VOLUME) return {water_consumed: value};
        },
    } satisfies Fz.Converter<"genAnalogInput", undefined, ["attributeReport", "readResponse"]>,
    binary_input: {
        cluster: "genBinaryInput",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            if (msg.data.presentValue === undefined) return;
            const value = Boolean(msg.data.presentValue);
            if (msg.endpoint.ID === EP_FLOW) return {leak: value};
            if (msg.endpoint.ID === EP_VOLUME) return {empty_pipe: value};
        },
    } satisfies Fz.Converter<"genBinaryInput", undefined, ["attributeReport", "readResponse"]>,
    // 0xFFFF / -128 / 0xFF mean "not measured"
    diagnostics: {
        cluster: "manuSpecificNaubo",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            const {amplitude, gain, quality} = msg.data;
            const payload: KeyValue = {};
            if (amplitude !== undefined) payload.us_amplitude = amplitude === 0xffff ? null : amplitude;
            if (gain !== undefined) payload.us_gain = gain === -128 ? null : gain / 2; // 0.5 dB steps
            if (quality !== undefined) payload.us_quality = quality === 0xff ? null : quality;
            return payload;
        },
    } satisfies Fz.Converter<"manuSpecificNaubo", NauboDiagnostics, ["attributeReport", "readResponse"]>,
};

function nanoflow(): ModernExtend {
    return {
        isModernExtend: true,
        fromZigbee: [fzLocal.analog_input, fzLocal.binary_input, fzLocal.diagnostics],
        exposes: [
            e.numeric("flow", ea.STATE).withUnit("L/min").withDescription("Current flow").withHomeAssistant({deviceClass: "volume_flow_rate"}),
            e.numeric("water_consumed", ea.STATE).withUnit("L").withDescription("Total volume").withHomeAssistant({deviceClass: "water"}),
            e.binary("leak", ea.STATE, true, false).withDescription("Leakage warning").withHomeAssistant({deviceClass: "problem"}),
            e.binary("empty_pipe", ea.STATE, true, false).withDescription("Empty pipe warning").withHomeAssistant({deviceClass: "problem"}),
            e
                .numeric("us_amplitude", ea.STATE)
                .withDescription("Signal amplitude (ADC counts)")
                .withCategory("diagnostic")
                .withHomeAssistant({enabledByDefault: false}),
            e
                .numeric("us_gain", ea.STATE)
                .withUnit("dB")
                .withDescription("Receive gain")
                .withCategory("diagnostic")
                .withHomeAssistant({enabledByDefault: false}),
            e
                .numeric("us_quality", ea.STATE)
                .withUnit("%")
                .withDescription("Signal quality")
                .withCategory("diagnostic")
                .withHomeAssistant({enabledByDefault: false}),
        ],
        // Bindings only; the sensor sets its own reporting intervals
        configure: [
            async (device, coordinatorEndpoint) => {
                const flow = device.getEndpoint(EP_FLOW);
                const volume = device.getEndpoint(EP_VOLUME);
                if (flow) await reporting.bind(flow, coordinatorEndpoint, ["genAnalogInput", "genBinaryInput", "manuSpecificNaubo"]);
                if (volume) await reporting.bind(volume, coordinatorEndpoint, ["genAnalogInput", "genBinaryInput"]);
            },
        ],
    };
}

export const definitions: DefinitionWithExtend[] = [
    {
        zigbeeModel: ["Nanoflow Z1"],
        model: "Nanoflow Z1",
        vendor: "Naubo",
        description: "Ultrasonic domestic water flow sensor",
        extend: [
            m.temperature({label: "Water temperature"}),
            m.battery(),
            m.deviceAddCustomCluster("manuSpecificNaubo", {
                name: "manuSpecificNaubo",
                ID: 0xfc70,
                attributes: {
                    amplitude: {name: "amplitude", ID: 0x0000, type: Zcl.DataType.UINT16},
                    gain: {name: "gain", ID: 0x0001, type: Zcl.DataType.INT8},
                    quality: {name: "quality", ID: 0x0002, type: Zcl.DataType.UINT8},
                },
                commands: {},
                commandsResponse: {},
            }),
            nanoflow(),
        ],
    },
];
