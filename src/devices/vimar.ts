import * as fz from "../converters/fromZigbee";
import * as tz from "../converters/toZigbee";
import * as exposes from "../lib/exposes";
import * as m from "../lib/modernExtend";
import * as reporting from "../lib/reporting";
import type {DefinitionWithExtend, Fz, KeyValueAny} from "../lib/types";
import * as utils from "../lib/utils";

const e = exposes.presets;

const fzLocal = {
    thermostat: {
        ...fz.thermostat,
        convert: (model, msg, publish, options, meta) => {
            const data = {...msg.data};
            // Reserved bit 8 can also be set: 256 = idle, 257 = heat
            if (data.runningState !== undefined) data.runningState &= 0xff;
            const result = fz.thermostat.convert(model, {...msg, data}, publish, options, meta) as KeyValueAny;
            const sequence = result.control_sequence_of_operation;
            if (sequence !== undefined && sequence !== meta.state?.control_sequence_of_operation) {
                meta.deviceExposesChanged();
            }
            return result;
        },
    } satisfies Fz.Converter<"hvacThermostat", undefined, ["attributeReport", "readResponse"]>,
};

export const definitions: DefinitionWithExtend[] = [
    {
        zigbeeModel: ["On_Off_Switch_Module_v1.0"],
        model: "03981",
        vendor: "Vimar",
        description: "IoT connected relay module",
        extend: [m.onOff({powerOnBehavior: false})],
    },
    {
        zigbeeModel: ["DimmerSwitch_v1.0"],
        model: "14595.0",
        vendor: "Vimar",
        description: "IoT connected dimmer mechanism 220-240V",
        extend: [m.light({configureReporting: true, powerOnBehavior: false})],
        endpoint: (device) => {
            return {default: 10};
        },
    },
    {
        zigbeeModel: ["2_Way_Switch_v1.0", "On_Off_Switch_v1.0"],
        model: "14592.0",
        vendor: "Vimar",
        description: "2-way switch IoT connected mechanism",
        extend: [m.onOff({powerOnBehavior: false})],
    },
    {
        zigbeeModel: ["Window_Cov_v1.0"],
        model: "14594",
        vendor: "Vimar",
        description: "Roller shutter with slat orientation and change-over relay",
        fromZigbee: [fz.cover_position_tilt],
        toZigbee: [tz.cover_state, tz.cover_position_tilt],
        exposes: [e.cover_position()],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(10);
            const binds = ["closuresWindowCovering"];
            await reporting.bind(endpoint, coordinatorEndpoint, binds);
            await reporting.currentPositionLiftPercentage(endpoint);
        },
    },
    {
        zigbeeModel: ["Window_Cov_Module_v1.0"],
        model: "03982",
        vendor: "Vimar",
        description: "Roller shutter with slat orientation and change-over relay",
        fromZigbee: [fz.cover_position_tilt],
        toZigbee: [tz.cover_state, tz.cover_position_tilt],
        exposes: [e.cover_position()],
    },
    {
        zigbeeModel: ["Mains_Power_Outlet_v1.0"],
        model: "14593",
        vendor: "Vimar",
        description: "16A outlet IoT connected",
        fromZigbee: [fz.on_off, fz.electrical_measurement],
        toZigbee: [tz.on_off],
        exposes: [e.switch(), e.power()],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(10);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genOnOff", "haElectricalMeasurement"]);
        },
    },
    {
        zigbeeModel: ["Thermostat_v0.1", "WheelThermostat_v1.0"],
        model: "02973.B",
        vendor: "Vimar",
        description: "Vimar IoT thermostat",
        version: "0.0.1",
        fromZigbee: [fzLocal.thermostat],
        toZigbee: [
            tz.thermostat_local_temperature,
            tz.thermostat_occupied_heating_setpoint,
            tz.thermostat_occupied_cooling_setpoint,
            tz.thermostat_system_mode,
        ],
        exposes: (device) => {
            // ctrlSeqeOfOper 2 = heating only: no cooling to expose
            const heatingOnly =
                !utils.isDummyDevice(device) && device.getEndpoint(10)?.getClusterAttributeValue("hvacThermostat", "ctrlSeqeOfOper") === 2;
            const climate = e.climate().withSetpoint("occupied_heating_setpoint", 4, 40, 0.1);
            if (!heatingOnly) climate.withSetpoint("occupied_cooling_setpoint", 4, 40, 0.1);
            return [climate.withLocalTemperature().withSystemMode(heatingOnly ? ["off", "heat"] : ["off", "heat", "cool"])];
        },
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(10);
            const binds = ["genBasic", "genIdentify", "hvacThermostat"];
            await reporting.bind(endpoint, coordinatorEndpoint, binds);
            await reporting.thermostatTemperature(endpoint);
            await endpoint.read("hvacThermostat", ["ctrlSeqeOfOper"]);
        },
    },
    {
        zigbeeModel: ["RemoteControl_v1.0"],
        model: "RemoteControl_v1.0",
        vendor: "Vimar",
        description: "Remote control IoT",
        extend: [m.commandsOnOff(), m.commandsWindowCovering(), m.commandsLevelCtrl()],
    },
];
