import {Zcl} from "zigbee-herdsman";
import * as exposes from "../lib/exposes";
import * as m from "../lib/modernExtend";
import * as reporting from "../lib/reporting";
import * as globalStore from "../lib/store";
import * as sunricher from "../lib/sunricher";
import type {DefinitionWithExtend, Fz} from "../lib/types";

const e = exposes.presets;
const ea = exposes.access;

const fzLocal = {
    cover_moving: {
        cluster: "closuresWindowCovering",
        type: ["attributeReport"],
        options: [exposes.options.invert_cover()],
        convert: (model, msg, publish, options, meta) => {
            const getDelta = (raw: number | undefined, previous: unknown) => {
                if (raw === undefined || raw > 100 || typeof previous !== "number") return 0;
                return (options.invert_cover ? 100 - raw : raw) - previous;
            };
            const lift = getDelta(msg.data.currentPositionLiftPercentage, meta.state?.position);
            const tilt = getDelta(msg.data.currentPositionTiltPercentage, meta.state?.tilt);
            if (lift === 0 && tilt === 0) return;

            const isLifting = lift !== 0 || globalStore.getValue(msg.device, "cover_lifting", false);
            globalStore.putValue(msg.device, "cover_lifting", isLifting);

            clearTimeout(globalStore.getValue(msg.device, "cover_moving_timer"));
            // 3 seconds of delay because reports are sometimes delayed by up to 2.3 seconds in testing.
            // This is to make sure we don't report STOP while it is still moving with delayed reports.
            // A larger delay risks exceeding the 5 second marker in HA, which is how long HA remembers
            // who sent a command - this could cause issues for users in automations,
            // when different actions should be taken based on who triggered the move.
            const timer = setTimeout(() => {
                globalStore.clearValue(msg.device, "cover_lifting");
                publish({moving: "STOP"});
            }, 3 * 1000).unref();
            globalStore.putValue(msg.device, "cover_moving_timer", timer);

            if (lift !== 0) return {moving: lift > 0 ? "UP" : "DOWN"};
            if (!isLifting) return {moving: tilt > 0 ? "UP" : "DOWN"};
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
