#include <NimBLEDevice.h>

String deviceId() {
  uint64_t mac = ESP.getEfuseMac();

  char id[12];
  snprintf(id, sizeof(id), "TAG_%02X%02X%02X",
           (uint8_t)(mac >> 24),
           (uint8_t)(mac >> 32),
           (uint8_t)(mac >> 40));

  return String(id);
}

String ID;

void setup() {
  Serial.begin(115200);

  ID = deviceId();

  NimBLEDevice::init("");

  // Transmit at +9 dBm (was dropped in the NimBLE rewrite; without this every
  // distance reads too far). Verified API: current NimBLE-Arduino (Arduino ESP32
  // core 3.x, esp-nimble-cpp 2.x) is setPower(int8_t dbm, type = All) — so
  // setPower(9) is +9 dBm. The older 1.x form setPower(ESP_PWR_LVL_P9) takes an
  // enum and must NOT be used here: on ESP32-S3 it quantises to +12 dBm.
  // Recalibrate after flashing: TX power changes every saved calibration point.
  if (!NimBLEDevice::setPower(9)) {
    Serial.println("WARN: NimBLE setPower(9) failed, using default TX power");
  }

  NimBLEAdvertising* adv = NimBLEDevice::getAdvertising();

  NimBLEAdvertisementData data;
  data.setFlags(0x06);
  data.setName(ID.c_str());

  adv->setAdvertisementData(data);

  // Non-connectable advertising
  adv->setConnectableMode(BLE_GAP_CONN_MODE_NON);
  adv->setDiscoverableMode(BLE_GAP_DISC_MODE_GEN);

  // 100 ms advertising interval
  adv->setMinInterval(160);
  adv->setMaxInterval(160);

  adv->start();

  Serial.println("BLE Tag Started");
  Serial.println(ID);
}

void loop() {
  delay(60000);
}