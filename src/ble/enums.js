/*
 * Shared names for Bluetooth device categories, connection states and measurements.
 * Responsibility lists possible readings; Priority orders preferred sensor types
 * when several can supply the same reading. Control modes distinguish holding
 * power (ERG), simulating a road slope, setting resistance and virtual gears.
 */

const Status = {
    disconnected: "disconnected",
    connected: "connected",
    connecting: "connecting",
    disconnecting: "disconnecting",
};

const Device = {
    controllable: 'controllable',
    speedCadenceSensor: 'speedCadenceSensor',
    powerMeter: 'powerMeter',
    heartRateMonitor: 'heartRateMonitor',
    raceController: 'raceController',
    smo2: 'smo2',
    coreTemp: 'coreTemp',
    openBikeControl: 'openBikeControl',
    generic: 'generic',
};

const ControlMode = {
    erg: 'erg',
    sim: 'sim',
    resistance: 'resistance',
    virtualGear: 'virtualGear',
};

export {
    Status,
    Device,
    ControlMode,
};

