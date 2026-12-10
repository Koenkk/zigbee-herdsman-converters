import {Zcl} from "zigbee-herdsman";
import * as fz from "../converters/fromZigbee";
import * as tz from "../converters/toZigbee";
import * as exposes from "../lib/exposes";
import {logger} from "../lib/logger";
import * as m from "../lib/modernExtend";
import * as reporting from "../lib/reporting";
import * as globalStore from "../lib/store";
import type {DefinitionWithExtend, OnEvent, Zh} from "../lib/types";

/*
 * Vendor-specific details recovered through static analysis of the Intuis
 * (Groupe Muller) firmwares. The same "intuisradiator" model covers two
 * hardware generations with slightly different attribute support:
 *  - nRF5340 based modules (e.g. MR305): keypadLockout is read/write only.
 *  - ESP32-C6 based modules (e.g. MR307): keypadLockout is reportable, local
 *    lock/unlock changes made on the device are pushed.
 * The thermostat attribute 0xFC00 (presence) is a standard
 * read/write/reportable attribute on both generations.
 */

const KEYPAD_LOCKOUT_POLL_KEY = "intuis_keypad_lockout_poll";
const KEYPAD_LOCKOUT_POLL_INTERVAL = 60 * 60 * 1000;

const clearKeypadLockoutPoll = (ieeeAddr: string): void => {
    clearTimeout(globalStore.getValue(ieeeAddr, KEYPAD_LOCKOUT_POLL_KEY));
    globalStore.clearValue(ieeeAddr, KEYPAD_LOCKOUT_POLL_KEY);
};

/**
 * Reporting for keypadLockout is only supported by the ESP32-C6 based
 * modules. The nRF based modules answer configureReporting with
 * UNREPORTABLE_ATTRIBUTE; only in that case fall back to polling the
 * attribute once per hour so that local lock/unlock changes are still
 * picked up.
 */
const setupKeypadLockout = async (device: Zh.Device): Promise<void> => {
    const endpoint = device.getEndpoint(1);
    clearKeypadLockoutPoll(device.ieeeAddr);
    try {
        await endpoint.configureReporting("hvacUserInterfaceCfg", [
            {
                attribute: "keypadLockout",
                minimumReportInterval: 0,
                maximumReportInterval: 3600,
                reportableChange: 1,
            },
        ]);
    } catch (error) {
        if (!String(error).includes("UNREPORTABLE")) {
            // Transport problem, not a capability statement: retry on the next
            // start/configure instead of starting to poll.
            logger.debug(`keypadLockout reporting probe failed: ${error}`, "zhc:intuis");
            return;
        }
        const poll = () => {
            const timer = setTimeout(async () => {
                try {
                    await endpoint.read("hvacUserInterfaceCfg", ["keypadLockout"]);
                } catch (readError) {
                    logger.debug(`keypadLockout poll failed: ${readError}`, "zhc:intuis");
                }
                if (globalStore.getValue(device.ieeeAddr, KEYPAD_LOCKOUT_POLL_KEY) === timer) {
                    poll();
                }
            }, KEYPAD_LOCKOUT_POLL_INTERVAL).unref();
            globalStore.putValue(device.ieeeAddr, KEYPAD_LOCKOUT_POLL_KEY, timer);
        };
        poll();
    }
};

export const definitions: DefinitionWithExtend[] = [
    {
        zigbeeModel: ["intuisradiator                 "],
        model: "intuisradiator",
        vendor: "Intuis",
        description: "Radiator with nativ and intuis 3.0",
        extend: [
            m.deviceEndpoints({endpoints: {1: 1, 5: 5}}),
            m.electricityMeter({
                cluster: "metering",
                power: false,
                // No `status`: the firmware never changes it and the ESP32-C6 based modules
                // reject its reporting (UNREPORTABLE_ATTRIBUTE)
                endpointNames: ["1"],
            }),
            m.occupancy({endpointNames: ["1"]}),
            // Presence flag: when set the thermostat applies the occupied heating
            // setpoint and reports its occupancy attributes, when cleared the
            // unoccupied (ECO) one.
            m.binary({
                name: "presence",
                cluster: "hvacThermostat",
                attribute: {ID: 0xfc00, type: Zcl.DataType.UINT8},
                valueOn: ["ON", 1],
                valueOff: ["OFF", 0],
                description: "Presence: drives the occupied/unoccupied (ECO) heating setpoint",
                endpointName: "1",
                reporting: {min: 1, max: 3600, change: 1},
            }),
            // Pairing state with the proprietary Intuis "home" network
            m.numeric({
                name: "intuis_pairing_state",
                cluster: "genBasic",
                attribute: {ID: 0xf010, type: Zcl.DataType.ENUM8},
                description: "Pairing state with the Intuis network: 1 = paired, 3/4 = pairing in progress, 255 = not paired",
                endpointNames: ["1"],
                entityCategory: "diagnostic",
                access: "STATE_GET",
                reporting: false,
            }),
        ],
        fromZigbee: [fz.thermostat, fz.hvac_user_interface],
        toZigbee: [
            tz.thermostat_local_temperature,
            tz.thermostat_occupied_heating_setpoint,
            tz.thermostat_unoccupied_heating_setpoint,
            tz.thermostat_running_state,
            tz.thermostat_system_mode,
            tz.thermostat_temperature_display_mode,
            tz.thermostat_keypad_lockout,
        ],
        exposes: [
            exposes.presets
                .climate()
                .withLocalTemperature()
                .withSetpoint("occupied_heating_setpoint", 7, 28, 0.5)
                .withSetpoint("unoccupied_heating_setpoint", 7, 28, 0.5)
                .withRunningState(["idle", "heat"])
                .withSystemMode(["off", "heat"])
                .withEndpoint("1"),
            exposes.presets.keypad_lockout(),
            new exposes.Enum("temperature_display_mode", exposes.access.ALL, ["celsius", "fahrenheit"]).withDescription(
                "Controls the temperature unit of the thermostat display.",
            ),
        ],
        configure: async (device, coordinatorEndpoint, definition) => {
            const endpoint = device.getEndpoint(1);

            await reporting.bind(endpoint, coordinatorEndpoint, ["hvacThermostat", "hvacUserInterfaceCfg"]);
            await reporting.thermostatTemperature(endpoint);
            await reporting.thermostatOccupiedHeatingSetpoint(endpoint);
            await reporting.thermostatRunningState(endpoint);
            await reporting.thermostatSystemMode(endpoint);

            // Only the ESP32-C6 based modules support keypadLockout reporting,
            // the nRF based ones are polled instead (see setupKeypadLockout)
            await setupKeypadLockout(device);

            // These are not reportable (nRF) so we poll them once
            await endpoint.read("hvacThermostat", ["unoccupiedHeatingSetpoint"]);
            await endpoint.read("hvacUserInterfaceCfg", ["tempDisplayMode"]);
            await endpoint.read("hvacUserInterfaceCfg", ["keypadLockout"]);
        },
        onEvent: (event: OnEvent.Event) => {
            if (event.type === "start") {
                // Devices that are already configured do not re-enter configure()
                // after a restart: redo the reporting vs polling decision once
                // the mesh has settled.
                const {device} = event.data;
                setTimeout(() => void setupKeypadLockout(device), 30_000).unref();
            } else if (event.type === "stop") {
                clearKeypadLockoutPoll(event.data.ieeeAddr);
            }
        },
        meta: {multiEndpoint: true},
    },
];
