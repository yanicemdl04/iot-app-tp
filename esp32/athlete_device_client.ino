#include <WiFi.h>
#include <WebSocketsClient.h>
#include <ArduinoJson.h>
#include <OneWire.h>
#include <DallasTemperature.h>
#include <TinyGPSPlus.h>
#include <HardwareSerial.h>
#include <HTTPClient.h>
#include <Preferences.h>
#include <math.h>  // Pour sqrt()

/* ==========================
   WIFI / BACKEND CONFIG
   ========================== */
const char* defaultSsid = "";
const char* defaultPassword = "";
const char* defaultServerIP = "192.168.1.100";
const int defaultServerPort = 3000;
const char* websocketPath = "/ws";

/* ==========================
   CAPTEURS
   ========================== */
#define TEMP_SENSOR_PIN 4
#define GPS_RX_PIN 16
#define GPS_TX_PIN 17
#define SMOOTHING_WINDOW 10
#define BODY_OFFSET 2.0
#define ECG_PIN 34
#define LO_PLUS 32
#define LO_MINUS 33

const int AGE = 20;
const int SAMPLE_DELAY = 5;
const int MIN_INTERVAL = 350;
const int MAX_INTERVAL = 1500;
const float FILTER_ALPHA = 0.1;
const unsigned long ECG_PRINT_INTERVAL = 500;

/* ==========================
   OBJETS
   ========================== */
OneWire oneWire(TEMP_SENSOR_PIN);
DallasTemperature sensors(&oneWire);
TinyGPSPlus gps;
HardwareSerial gpsSerial(2);
WebSocketsClient webSocket;
Preferences prefs;

/* ==========================
   ETAT
   ========================== */
float tempBuffer[SMOOTHING_WINDOW];
int bufferIndex = 0;
bool bufferFilled = false;

String sessionId = "";
String authToken = "";
String refreshToken = "";

bool isConnected = false;
bool isAuthenticated = false;
bool sessionCreated = false;
bool pairingRequired = false;

int ecgRawValue = 0;
bool ecgLeadsOff = true;
int bpm = 0;
int currentZone = 0;
long score = 0;
bool beatLock = false;
unsigned long lastBeatTime = 0;
unsigned long lastScoreUpdate = 0;
unsigned long lastEcgPrint = 0;
unsigned long lastEcgSample = 0;

float filteredSignal = 0;
float signalAverage = 0;
float dynamicThreshold = 0;

#define BPM_SAMPLES 5
int bpmHistory[BPM_SAMPLES] = {0};
int bpmIndex = 0;
int bpmSamplesFilled = 0;

// --- Nouvelles variables pour VFC ---
#define RR_INTERVAL_BUFFER_SIZE 30
unsigned long rrIntervals[RR_INTERVAL_BUFFER_SIZE];
int rrIndex = 0;
int rrCount = 0;
float vfc = 0; // RMSSD en ms

// --- Nouvelles variables pour GPS (distance, dénivelé) ---
float lastLat = 0, lastLon = 0;
float lastAlt = 0;
float totalDistance = 0;        // en mètres
float totalElevationGain = 0;    // dénivelé positif cumulé en mètres
float totalElevationLoss = 0;     // dénivelé négatif (optionnel)
bool hasLastValidPos = false;

unsigned long lastDataSend = 0;
const unsigned long DATA_INTERVAL = 5000;
const unsigned long AUTH_RECOVERY_RETRY_MS = 15000;
unsigned long lastAuthRecoveryAttempt = 0;

String wifiSsid = "";
String wifiPassword = "";
String backendHost = "";
int backendPort = defaultServerPort;
bool wsInitialized = false;
String serialInputBuffer = "";
String pendingPairCode = "";
String pendingPairVerifier = "";

/* ==========================
   UTILITAIRES STOCKAGE
   ========================== */
void saveTokens() {
  prefs.begin("iot-auth", false);
  prefs.putString("access_token", authToken);
  prefs.putString("refresh_token", refreshToken);
  prefs.end();
}

void loadTokens() {
  prefs.begin("iot-auth", true);
  authToken = prefs.getString("access_token", "");
  refreshToken = prefs.getString("refresh_token", "");
  prefs.end();
}

void clearTokens() {
  authToken = "";
  refreshToken = "";
  prefs.begin("iot-auth", false);
  prefs.remove("access_token");
  prefs.remove("refresh_token");
  prefs.end();
}

void saveNetworkConfig() {
  prefs.begin("iot-net", false);
  prefs.putString("ssid", wifiSsid);
  prefs.putString("password", wifiPassword);
  prefs.putString("server_ip", backendHost);
  prefs.putInt("server_port", backendPort);
  prefs.end();
}

void loadNetworkConfig() {
  prefs.begin("iot-net", true);
  wifiSsid = prefs.getString("ssid", defaultSsid);
  wifiPassword = prefs.getString("password", defaultPassword);
  backendHost = prefs.getString("server_ip", defaultServerIP);
  backendPort = prefs.getInt("server_port", defaultServerPort);
  prefs.end();

  wifiSsid.trim();
  backendHost.trim();
  if (backendPort <= 0 || backendPort > 65535) {
    backendPort = defaultServerPort;
  }
}

void resetNetworkConnectionState() {
  webSocket.disconnect();
  wsInitialized = false;
  isConnected = false;
  isAuthenticated = false;
  sessionCreated = false;
  sessionId = "";
}

/* ==========================
   HTTP AUTH
   ========================== */
String readLineBlocking(const char* prompt) {
  Serial.println(prompt);
  while (!Serial.available()) {
    delay(50);
  }
  String value = Serial.readStringUntil('\n');
  value.trim();
  return value;
}

bool parseAuthResponse(const String& payload, String& outAccess, String& outRefresh, String& outRole) {
  StaticJsonDocument<2048> doc;
  DeserializationError error = deserializeJson(doc, payload);
  if (error) {
    Serial.print("JSON auth invalide: ");
    Serial.println(error.c_str());
    return false;
  }

  bool success = doc["success"] | false;
  if (!success) {
    const char* message = doc["message"] | "Erreur d'authentification";
    Serial.print("Auth HTTP refusee: ");
    Serial.println(message);
    return false;
  }

  outAccess = doc["data"]["accessToken"] | "";
  if (outAccess.length() == 0) {
    outAccess = doc["data"]["token"] | "";
  }
  outRefresh = doc["data"]["refreshToken"] | "";
  outRole = doc["data"]["user"]["role"] | "";
  
  return outAccess.length() > 0;
}

bool exchangePairCodeForTokens(const String& pairCode, const String& pairVerifier) {
  HTTPClient http;
  String url = String("http://") + backendHost + ":" + String(backendPort) + "/api/auth/device/exchange";
  http.begin(url);
  http.setTimeout(10000);
  http.addHeader("Content-Type", "application/json");

  StaticJsonDocument<192> req;
  req["pairCode"] = pairCode;
  req["pairVerifier"] = pairVerifier;
  String body;
  serializeJson(req, body);

  int status = http.POST(body);
  String response = http.getString();
  http.end();

  if (status != 200) {
    Serial.print("Echec exchange pair code HTTP ");
    Serial.println(status);
    Serial.println(response);
    return false;
  }

  String access;
  String refresh;
  String role;
  if (!parseAuthResponse(response, access, refresh, role)) {
    return false;
  }

  if (role != "ATHLETE") {
    Serial.print("Role refuse pour device: ");
    Serial.println(role);
    clearTokens();
    return false;
  }

  authToken = access;
  refreshToken = refresh;
  saveTokens();
  return true;
}

bool refreshAccessToken() {
  if (refreshToken.length() == 0) {
    return false;
  }

  HTTPClient http;
  String url = String("http://") + backendHost + ":" + String(backendPort) + "/api/auth/refresh";
  http.begin(url);
  http.setTimeout(10000);
  http.addHeader("Content-Type", "application/json");

  StaticJsonDocument<256> req;
  req["refreshToken"] = refreshToken;
  String body;
  serializeJson(req, body);

  int status = http.POST(body);
  String response = http.getString();
  http.end();

  if (status != 200) {
    Serial.print("Refresh token KO HTTP ");
    Serial.println(status);
    Serial.println(response);
    clearTokens();
    return false;
  }

  String access;
  String refresh;
  String role;
  if (!parseAuthResponse(response, access, refresh, role)) {
    clearTokens();
    return false;
  }

  if (role != "ATHLETE") {
    Serial.print("Role refuse apres refresh: ");
    Serial.println(role);
    clearTokens();
    return false;
  }

  authToken = access;
  refreshToken = refresh;
  saveTokens();
  return true;
}

bool ensureDeviceToken() {
  if (authToken.length() > 0 && refreshToken.length() > 0) {
    return refreshAccessToken();
  }

  if (refreshToken.length() > 0) {
    return refreshAccessToken();
  }

  Serial.println("Aucun token present. Appairage requis via l'interface.");
  return false;
}

/* ==========================
   WEBSOCKET
   ========================== */
void startWebSocketIfNeeded();
void connectWiFi();
void handleSerialProvisioning();
void maybeProcessPendingPairCode();
void sendAuthentication();
void createSession();
void handleWebSocketMessage(char* payload);
void filterSignal(int raw);
void smoothBPM(int newBpm);
void detectBeat();
void updateZone();
void updateScore();
void readEcgAndUpdateMetrics();
void displayEcgData();

void webSocketEvent(WStype_t type, uint8_t* payload, size_t length) {
  switch (type) {
    case WStype_DISCONNECTED:
      Serial.println("WebSocket deconnecte");
      isConnected = false;
      isAuthenticated = false;
      sessionCreated = false;
      sessionId = "";
      break;

    case WStype_CONNECTED:
      Serial.println("WebSocket connecte");
      isConnected = true;
      sendAuthentication();
      break;

    case WStype_TEXT:
      Serial.printf("WS message: %s\n", payload);
      handleWebSocketMessage((char*)payload);
      break;

    case WStype_ERROR:
      Serial.println("Erreur WebSocket");
      break;

    case WStype_PING:
      Serial.println("Ping recu");
      break;

    case WStype_PONG:
      Serial.println("Pong recu");
      break;

    default:
      break;
  }
}

void handleWebSocketMessage(char* payload) {
  StaticJsonDocument<768> doc;
  DeserializationError error = deserializeJson(doc, payload);
  if (error) {
    Serial.print("Erreur parsing JSON: ");
    Serial.println(error.c_str());
    return;
  }

  const char* type = doc["type"] | "";

  if (strcmp(type, "welcome") == 0) {
    Serial.println("Welcome recu");
    return;
  }

  if (strcmp(type, "auth_response") == 0) {
    bool success = doc["success"] | false;
    if (success) {
      const char* role = doc["user"]["role"] | "";
      if (strcmp(role, "ATHLETE") != 0) {
        Serial.print("Auth refusee: role ");
        Serial.println(role);
        clearTokens();
        isAuthenticated = false;
        pairingRequired = true;
        webSocket.disconnect();
        return;
      }

      Serial.println("Authentification reussie (ATHLETE)");
      isAuthenticated = true;
      pairingRequired = false;
      createSession();
    } else {
      Serial.println("Authentification WS echouee, tentative refresh token...");
      isAuthenticated = false;
      if (refreshAccessToken()) {
        sendAuthentication();
      } else {
        pairingRequired = true;
      }
    }
    return;
  }

  if (strcmp(type, "session_created") == 0) {
    sessionId = doc["sessionId"].as<String>();
    sessionCreated = true;
    // Réinitialiser les métriques GPS pour la nouvelle session
    totalDistance = 0;
    totalElevationGain = 0;
    totalElevationLoss = 0;
    hasLastValidPos = false;
    Serial.print("Session creee: ");
    Serial.println(sessionId);
    return;
  }

  if (strcmp(type, "data_received") == 0) {
    bool success = doc["success"] | false;
    if (success) {
      Serial.println("Donnees capteur confirmees par serveur");
    }
    return;
  }

  if (strcmp(type, "error") == 0) {
    const char* message = doc["message"] | "Erreur";
    Serial.print("Erreur serveur WS: ");
    Serial.println(message);
    if (strstr(message, "ATHLETE") != nullptr || strstr(message, "auth") != nullptr) {
      pairingRequired = true;
    }
    return;
  }
}

void sendAuthentication() {
  if (authToken.length() == 0) {
    Serial.println("Token vide: appairage requis");
    pairingRequired = true;
    return;
  }

  StaticJsonDocument<384> doc;
  doc["type"] = "auth";
  doc["token"] = authToken;
  doc["clientType"] = "device";

  String jsonString;
  serializeJson(doc, jsonString);
  webSocket.sendTXT(jsonString);
  Serial.println("Authentification WS envoyee");
}

void createSession() {
  if (sessionCreated) {
    return;
  }

  StaticJsonDocument<256> doc;
  doc["type"] = "create_session";
  doc["activityType"] = "RUNNING";
  doc["notes"] = "Session ESP32 temps reel";

  String jsonString;
  serializeJson(doc, jsonString);
  webSocket.sendTXT(jsonString);
  Serial.println("Demande creation session envoyee");
}

void sendSensorData(float bodyTemp, float lat, float lon, float alt) {
  if (!isConnected || !isAuthenticated || !sessionCreated) {
    Serial.println("Pas connecte/auth/session active, envoi ignore");
    return;
  }

  StaticJsonDocument<768> doc; // Agrandi pour accueillir les nouveaux champs
  doc["type"] = "sensor_data";
  doc["heartRate"] = bpm > 0 ? bpm : 0;
  doc["ecgValue"] = ecgLeadsOff ? 0 : ecgRawValue;
  doc["ecgLeadsOff"] = ecgLeadsOff ? 1 : 0;
  doc["heartZone"] = currentZone;
  doc["cardioScore"] = score;
  doc["temperature"] = bodyTemp;
  doc["spo2"] = 95 + random(0, 5);
  doc["latitude"] = lat;
  doc["longitude"] = lon;
  doc["altitude"] = alt;

  // Nouveaux champs
  doc["vfc"] = vfc;                          // Variabilité en ms
  doc["speed"] = gps.speed.isValid() ? gps.speed.kmph() : 0; // Vitesse en km/h
  doc["totalDistance"] = totalDistance;      // Distance cumulée en mètres
  doc["elevationGain"] = totalElevationGain; // Dénivelé positif cumulé en mètres

  String jsonString;
  serializeJson(doc, jsonString);
  webSocket.sendTXT(jsonString);
  Serial.println("Donnees capteur envoyees");
}

/* ==========================
   CAPTEURS
   ========================== */
float smoothTemperature(float newValue) {
  tempBuffer[bufferIndex] = newValue;
  bufferIndex = (bufferIndex + 1) % SMOOTHING_WINDOW;
  if (bufferIndex == 0) bufferFilled = true;

  float sum = 0.0;
  int count = bufferFilled ? SMOOTHING_WINDOW : bufferIndex;
  if (count == 0) count = 1;

  for (int i = 0; i < count; i++) {
    sum += tempBuffer[i];
  }
  return sum / count;
}

void filterSignal(int raw) {
  filteredSignal = FILTER_ALPHA * raw + (1.0 - FILTER_ALPHA) * filteredSignal;
  signalAverage = 0.001 * filteredSignal + 0.999 * signalAverage;
  dynamicThreshold = signalAverage + 120.0;
}

void smoothBPM(int newBpm) {
  bpmHistory[bpmIndex] = newBpm;
  bpmIndex = (bpmIndex + 1) % BPM_SAMPLES;
  if (bpmSamplesFilled < BPM_SAMPLES) {
    bpmSamplesFilled++;
  }

  long sum = 0;
  for (int i = 0; i < bpmSamplesFilled; i++) {
    sum += bpmHistory[i];
  }

  bpm = bpmSamplesFilled > 0 ? (int)(sum / bpmSamplesFilled) : 0;
}

void detectBeat() {
  const unsigned long now = millis();

  if (filteredSignal > dynamicThreshold && !beatLock) {
    const unsigned long interval = now - lastBeatTime;

    if (lastBeatTime > 0 && interval > (unsigned long)MIN_INTERVAL && interval < (unsigned long)MAX_INTERVAL) {
      const int newBpm = 60000 / interval;
      smoothBPM(newBpm);

      // --- Stockage de l'intervalle pour la VFC ---
      rrIntervals[rrIndex] = interval;
      rrIndex = (rrIndex + 1) % RR_INTERVAL_BUFFER_SIZE;
      if (rrCount < RR_INTERVAL_BUFFER_SIZE) rrCount++;

      // Calcul du RMSSD (Root Mean Square of Successive Differences) sur les intervalles disponibles
      if (rrCount >= 2) {
        unsigned long sumSqDiff = 0;
        int n = rrCount;
        // Parcourir les n-1 différences successives en ordre chronologique
        // On utilise un index circulaire : on commence par le plus ancien
        int startIdx = (rrIndex - n + RR_INTERVAL_BUFFER_SIZE) % RR_INTERVAL_BUFFER_SIZE;
        for (int i = 0; i < n-1; i++) {
          int idx1 = (startIdx + i) % RR_INTERVAL_BUFFER_SIZE;
          int idx2 = (startIdx + i + 1) % RR_INTERVAL_BUFFER_SIZE;
          long diff = (long)rrIntervals[idx2] - (long)rrIntervals[idx1];
          sumSqDiff += diff * diff;
        }
        vfc = sqrt((float)sumSqDiff / (n-1)); // RMSSD en ms
      }
    }

    lastBeatTime = now;
    beatLock = true;
  }

  if (filteredSignal < signalAverage) {
    beatLock = false;
  }
}

void updateZone() {
  if (bpm <= 0) {
    currentZone = 0;
    return;
  }

  const int fcMax = 220 - AGE;
  const float pct = (float)bpm / (float)fcMax * 100.0;

  if (pct < 60.0) currentZone = 1;
  else if (pct < 70.0) currentZone = 2;
  else if (pct < 80.0) currentZone = 3;
  else if (pct < 90.0) currentZone = 4;
  else currentZone = 5;
}

void updateScore() {
  const unsigned long now = millis();
  if (now - lastScoreUpdate >= 1000) {
    score += currentZone;
    lastScoreUpdate = now;
  }
}

void displayEcgData() {
  const unsigned long now = millis();
  if (now - lastEcgPrint < ECG_PRINT_INTERVAL) {
    return;
  }

  lastEcgPrint = now;
  Serial.print("ECG:");
  Serial.print(ecgRawValue);
  Serial.print(" | LeadsOff:");
  Serial.print(ecgLeadsOff ? 1 : 0);
  Serial.print(" | BPM:");
  Serial.print(bpm);
  Serial.print(" | VFC(ms):");
  Serial.print(vfc, 1);
  Serial.print(" | Zone:");
  Serial.print(currentZone);
  Serial.print(" | Score:");
  Serial.println(score);
}

void readEcgAndUpdateMetrics() {
  if (digitalRead(LO_PLUS) == HIGH || digitalRead(LO_MINUS) == HIGH) {
    ecgLeadsOff = true;
    ecgRawValue = 0;
    bpm = 0;
    currentZone = 0;
    beatLock = false;
    displayEcgData();
    return;
  }

  ecgLeadsOff = false;
  ecgRawValue = analogRead(ECG_PIN);
  filterSignal(ecgRawValue);
  detectBeat();
  updateZone();
  updateScore();
  displayEcgData();
}

// --- Mise à jour des métriques GPS (distance, dénivelé) ---
void updateGpsMetrics() {
  if (gps.location.isValid() && gps.altitude.isValid()) {
    float lat = gps.location.lat();
    float lon = gps.location.lng();
    float alt = gps.altitude.meters();

    if (hasLastValidPos) {
      // Distance entre la dernière position et la nouvelle
      float dist = TinyGPSPlus::distanceBetween(lastLat, lastLon, lat, lon);
      totalDistance += dist;

      // Dénivelé positif
      float diffAlt = alt - lastAlt;
      if (diffAlt > 0) {
        totalElevationGain += diffAlt;
      } else {
        totalElevationLoss += (-diffAlt); // optionnel
      }
    }

    lastLat = lat;
    lastLon = lon;
    lastAlt = alt;
    hasLastValidPos = true;
  }
}

void sendSerialProvisionMessage(const char* type, bool success, const String& message) {
  StaticJsonDocument<320> doc;
  doc["type"] = type;
  doc["success"] = success;
  doc["message"] = message;
  doc["wifiConnected"] = WiFi.status() == WL_CONNECTED;
  doc["ssid"] = wifiSsid;
  doc["serverIP"] = backendHost;
  doc["serverPort"] = backendPort;
  doc["tokenStored"] = authToken.length() > 0;

  String output;
  serializeJson(doc, output);
  Serial.println(output);
}

void maybeProcessPendingPairCode() {
  static unsigned long lastProvisionPairAttempt = 0;
  const unsigned long PROVISION_PAIR_RETRY_MS = 10000;

  if (pendingPairCode.length() == 0 || pendingPairVerifier.length() == 0) {
    return;
  }

  if (WiFi.status() != WL_CONNECTED) {
    return;
  }

  const unsigned long now = millis();
  if (now - lastProvisionPairAttempt < PROVISION_PAIR_RETRY_MS) {
    return;
  }
  lastProvisionPairAttempt = now;

  Serial.println("Tentative d'appairage via donnees recues de l'interface...");
  const bool paired = exchangePairCodeForTokens(pendingPairCode, pendingPairVerifier);
  if (paired) {
    pendingPairCode = "";
    pendingPairVerifier = "";
    pairingRequired = false;
    sendSerialProvisionMessage("pairing_result", true, "Appairage automatique reussi.");
    if (isConnected) {
      sendAuthentication();
    }
    return;
  }

  pendingPairCode = "";
  pendingPairVerifier = "";
  pairingRequired = true;
  sendSerialProvisionMessage("pairing_result", false, "Echec appairage automatique. Regenerer un code.");
}

void handleSerialProvisioning() {
  while (Serial.available() > 0) {
    const char incoming = (char)Serial.read();
    if (incoming == '\r') {
      continue;
    }

    if (incoming != '\n') {
      serialInputBuffer += incoming;
      if (serialInputBuffer.length() > 1024) {
        serialInputBuffer = "";
      }
      continue;
    }

    String line = serialInputBuffer;
    serialInputBuffer = "";
    line.trim();
    if (line.length() == 0) {
      continue;
    }

    StaticJsonDocument<512> doc;
    DeserializationError err = deserializeJson(doc, line);
    if (err) {
      sendSerialProvisionMessage("provision_error", false, "Commande serie invalide (JSON attendu).");
      continue;
    }

    const char* type = doc["type"] | "";
    if (strcmp(type, "get_config") == 0) {
      sendSerialProvisionMessage("config_state", true, "Configuration actuelle.");
      continue;
    }

    if (strcmp(type, "provision") != 0) {
      sendSerialProvisionMessage("provision_error", false, "Type de commande inconnu.");
      continue;
    }

    bool networkUpdated = false;
    if (!doc["ssid"].isNull()) {
      wifiSsid = doc["ssid"].as<String>();
      wifiSsid.trim();
      networkUpdated = true;
    }
    if (!doc["password"].isNull()) {
      wifiPassword = doc["password"].as<String>();
      networkUpdated = true;
    }
    if (!doc["serverIP"].isNull()) {
      backendHost = doc["serverIP"].as<String>();
      backendHost.trim();
      networkUpdated = true;
    }
    if (!doc["serverPort"].isNull()) {
      const int newPort = doc["serverPort"].as<int>();
      if (newPort > 0 && newPort <= 65535) {
        backendPort = newPort;
        networkUpdated = true;
      }
    }

    if (networkUpdated) {
      saveNetworkConfig();
      resetNetworkConnectionState();
      WiFi.disconnect();
    }

    if (!doc["pairCode"].isNull() && !doc["pairVerifier"].isNull()) {
      pendingPairCode = doc["pairCode"].as<String>();
      pendingPairVerifier = doc["pairVerifier"].as<String>();
      pendingPairCode.trim();
      pendingPairVerifier.trim();
    }

    if (doc["clearTokens"] | false) {
      clearTokens();
      pairingRequired = true;
    }

    sendSerialProvisionMessage("provision_ack", true, "Configuration recue. Reconnexion en cours.");
  }
}

void connectWiFi() {
  if (wifiSsid.length() == 0) {
    Serial.println("Configuration WiFi absente. Provisionnez via l'interface.");
    return;
  }

  Serial.print("Connexion WiFi");
  WiFi.mode(WIFI_STA);
  WiFi.begin(wifiSsid.c_str(), wifiPassword.c_str());

  int attempts = 0;
  while (WiFi.status() != WL_CONNECTED && attempts < 20) {
    delay(500);
    Serial.print(".");
    attempts++;
  }

  if (WiFi.status() == WL_CONNECTED) {
    Serial.println("\nWiFi connecte");
    Serial.print("IP locale: ");
    Serial.println(WiFi.localIP());
  } else {
    Serial.println("\nEchec WiFi");
  }
}

void startWebSocketIfNeeded() {
  if (wsInitialized || WiFi.status() != WL_CONNECTED) {
    return;
  }

  if (backendHost.length() == 0) {
    Serial.println("Serveur backend non configure.");
    return;
  }

  webSocket.begin(backendHost.c_str(), backendPort, websocketPath);
  webSocket.onEvent(webSocketEvent);
  webSocket.setReconnectInterval(5000);
  wsInitialized = true;

  Serial.printf("WS configure: ws://%s:%d%s\n", backendHost.c_str(), backendPort, websocketPath);
}

void recoverAuthIfRequired() {
  if (!pairingRequired) {
    return;
  }

  unsigned long now = millis();
  if (now - lastAuthRecoveryAttempt < AUTH_RECOVERY_RETRY_MS) {
    return;
  }
  lastAuthRecoveryAttempt = now;

  Serial.println("Recuperation token en cours...");
  if (refreshAccessToken()) {
    pairingRequired = false;
    Serial.println("Refresh token OK");
    if (isConnected) {
      sendAuthentication();
    }
    return;
  }

  if (pendingPairCode.length() > 0 && pendingPairVerifier.length() > 0) {
    maybeProcessPendingPairCode();
    return;
  }

  Serial.println("Refresh indisponible. En attente d'un code d'appairage via l'interface.");
}

/* ==========================
   SETUP / LOOP
   ========================== */
void setup() {
  Serial.begin(115200);
  gpsSerial.begin(9600, SERIAL_8N1, GPS_RX_PIN, GPS_TX_PIN);

  sensors.begin();
  sensors.setResolution(12);

  pinMode(LO_PLUS, INPUT_PULLDOWN);
  pinMode(LO_MINUS, INPUT_PULLDOWN);
  analogReadResolution(12);

  Serial.println();
  Serial.println("==================================================");
  Serial.println("ESP32 Athlete Device - IoT Tracking");
  Serial.println("==================================================");
  Serial.println("Mode production: MPU/steps/calories/battery simules desactives");

  loadNetworkConfig();
  Serial.printf("Config chargee: SSID='%s' serveur='%s:%d'\n", wifiSsid.c_str(), backendHost.c_str(), backendPort);

  connectWiFi();
  loadTokens();
  if (WiFi.status() == WL_CONNECTED && !ensureDeviceToken()) {
    Serial.println("Token non disponible au demarrage. Appairage requis.");
    pairingRequired = true;
  }

  startWebSocketIfNeeded();
}

void loop() {
  handleSerialProvisioning();

  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("WiFi perdu, reconnexion...");
    connectWiFi();
    delay(2000);
    return;
  }

  startWebSocketIfNeeded();
  webSocket.loop();
  maybeProcessPendingPairCode();
  recoverAuthIfRequired();

  // Lecture ECG à intervalle régulier
  if (millis() - lastEcgSample >= (unsigned long)SAMPLE_DELAY) {
    lastEcgSample = millis();
    readEcgAndUpdateMetrics();
  }

  // Traitement des données GPS
  while (gpsSerial.available() > 0) {
    gps.encode(gpsSerial.read());
  }
  // Si une nouvelle position GPS valide est disponible, mettre à jour les métriques
  if (gps.location.isUpdated()) {
    updateGpsMetrics();
  }

  // Envoi périodique des données au serveur
  unsigned long currentMillis = millis();
  if (currentMillis - lastDataSend >= DATA_INTERVAL) {
    lastDataSend = currentMillis;

    sensors.requestTemperatures();
    delay(750); // Attente de la conversion

    float skinTemp = sensors.getTempCByIndex(0);
    if (skinTemp == DEVICE_DISCONNECTED_C) {
      Serial.println("Capteur temperature non detecte");
      skinTemp = 36.0;
    }

    float smoothTemp = smoothTemperature(skinTemp);
    float bodyTemp = smoothTemp + BODY_OFFSET;

    float lat = gps.location.isValid() ? gps.location.lat() : 0.0;
    float lon = gps.location.isValid() ? gps.location.lng() : 0.0;
    float alt = gps.altitude.isValid() ? gps.altitude.meters() : 0.0;

    Serial.println("\n--- Lecture capteurs ---");
    Serial.printf("Temp peau: %.1f C\n", smoothTemp);
    Serial.printf("Temp corps: %.1f C\n", bodyTemp);
    Serial.printf("GPS: %.6f, %.6f\n", lat, lon);
    Serial.printf("Altitude: %.1f m\n", alt);
    Serial.printf("Vitesse: %.1f km/h\n", gps.speed.isValid() ? gps.speed.kmph() : 0);
    Serial.printf("Distance totale: %.1f m\n", totalDistance);
    Serial.printf("Dénivelé +: %.1f m\n", totalElevationGain);
    Serial.printf("ECG: %d | LeadsOff: %d | BPM: %d | VFC: %.1f ms | Zone: %d | Score: %ld\n",
      ecgRawValue, ecgLeadsOff ? 1 : 0, bpm, vfc, currentZone, score);
    Serial.printf("Etat: %s\n", sessionCreated ? "Session active" : "En attente");

    sendSensorData(bodyTemp, lat, lon, alt);
  }
}
