import {Zcl} from "zigbee-herdsman";
import * as fz from "../converters/fromZigbee";
import * as exposes from "../lib/exposes";
import * as m from "../lib/modernExtend";
import * as reporting from "../lib/reporting";
import * as globalStore from "../lib/store";
import * as sunricher from "../lib/sunricher";
import type {DefinitionWithExtend, Fz, KeyValueAny} from "../lib/types";

const e = exposes.presets;
const ea = exposes.access;

const fzLocal = {
    // Device doesn't report whether it is moving, derive it from position/tilt changes.
    cover_moving: {
        cluster: "closuresWindowCovering",
        type: ["attributeReport"],
        convert: (model, msg, publish, options, meta) => {
            const current = fz.cover_position_tilt.convert(model, msg, publish, options, meta) as KeyValueAny;
            const delta = current.position - Number(meta.state.position) || current.tilt - Number(meta.state.tilt);
            if (!delta) return;

            // Reports can be delayed by up to 2.3 seconds while moving.
            clearTimeout(globalStore.getValue(msg.device, "moving_timer"));
            globalStore.putValue(
                msg.device,
                "moving_timer",
                setTimeout(() => publish({moving: "STOP"}), 3000),
            );
            return {moving: delta > 0 ? "UP" : "DOWN"};
        },
    } satisfies Fz.Converter<"closuresWindowCovering", undefined, ["attributeReport"]>,
};

export const definitions: DefinitionWithExtend[] = [
    {
        zigbeeModel: ["S-ZB-PDM1-R251"],
        model: "S-ZB-PDM1-R251",
        vendor: "smarli.",
        description: "phase dimmer",
        extend: [m.light({configureReporting: true}), m.electricityMeter(), sunricher.extend.externalSwitchType(), sunricher.extend.minimumPWM()],
    },
    {
        zigbeeModel: ["S-ZB-1RE1-R251"],
        model: "S-ZB-1RE1-R251",
        vendor: "smarli.",
        description: "relay",
        extend: [
            m.identify(),
            m.commandsScenes({endpointNames: ["1", "2"]}),
            m.deviceEndpoints({endpoints: {"1": 1, "2": 2, "3": 3}}),
            m.onOff({powerOnBehavior: false, endpointNames: ["1", "2"], configureReporting: true}),
            m.electricityMeter({endpointNames: ["3"]}),
        ],
    },
    {
        zigbeeModel: ["S-ZB-COV1-R251"],
        model: "S-ZB-COV1-R251",
        vendor: "smarli.",
        description: "cover",
        extend: [
            m.deviceEndpoints({endpoints: {"3": 3}}),
            m.windowCovering({
                controls: ["lift", "tilt"],
                coverInverted: true,
                configureReporting: true,
            }),
            m.electricityMeter({endpointNames: ["3"]}),
            m.enumLookup({
                name: "curtain_type",
                cluster: "closuresWindowCovering",
                attribute: {ID: 0x1000, type: Zcl.DataType.ENUM8},
                lookup: {
                    normal: 0,
                    venetian_blind: 1,
                },
                description: "Configure curtain type",
                access: "ALL",
                entityCategory: "config",
            }),
            sunricher.extend.motorControl(),
            m.identify(),
        ],
        fromZigbee: [fzLocal.cover_moving],
        exposes: [e.enum("moving", ea.STATE, ["UP", "STOP", "DOWN"]).withHomeAssistant({enabledByDefault: false})],
        meta: {
            coverPositionTiltDisableReport: true,
        },
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["closuresWindowCovering"]);
            await reporting.currentPositionLiftPercentage(endpoint);
            await reporting.currentPositionTiltPercentage(endpoint);
        },
    },
];
