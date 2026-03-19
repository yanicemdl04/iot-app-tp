const http = require('http');
const jwt = require('jsonwebtoken');
const WebSocket = require('ws');
const app = require('./app');
const config = require('./config/config');
const prisma = require('./config/database');
const { logSecurityEvent } = require('./utils/securityLogger');

const PORT = config.port;
const server = http.createServer(app);

const wss = new WebSocket.Server({
  server,
  path: '/ws',
});

const activeWebSocketSessions = new Map();
const websocketClients = new Map();

const buildWsSecurityRequest = (req) => ({
  headers: req.headers,
  method: 'WS',
  originalUrl: req.url || '/ws',
  ip: req.socket?.remoteAddress,
  socket: req.socket,
});

const safeSend = (ws, payload) => {
  if (ws.readyState !== WebSocket.OPEN) {
    return;
  }
  ws.send(JSON.stringify(payload));
};

const isCoachOrAdmin = (role) => role === 'COACH' || role === 'ADMIN';
const isAdmin = (role) => role === 'ADMIN';

const toNullableFloat = (value) => {
  if (value === undefined || value === null || value === '') return null;
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const toNullableInt = (value) => {
  if (value === undefined || value === null || value === '') return null;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : null;
};

const verifyAccessToken = (token) => {
  const decoded = jwt.verify(token, config.jwt.accessSecret, {
    issuer: config.jwt.issuer,
    audience: config.jwt.audience,
  });

  if (decoded.type !== 'access') {
    throw new Error('INVALID_TOKEN_TYPE');
  }

  return decoded;
};

const isManagerForOwner = (clientContext, options) => {
  if (!isCoachOrAdmin(clientContext.role)) {
    return false;
  }

  if (!options.managerUserId) {
    return false;
  }

  return clientContext.userId === options.managerUserId;
};

const canReceiveBroadcast = (clientContext, options) => {
  if (!clientContext || !clientContext.isAuthenticated) {
    return false;
  }

  if (clientContext.clientType !== 'web') {
    return false;
  }

  if (isAdmin(clientContext.role)) {
    if (options.requireSubscription && options.sessionId) {
      return clientContext.sessionSubscriptions.has(options.sessionId);
    }
    return true;
  }

  const isOwner = options.ownerUserId && clientContext.userId === options.ownerUserId;
  const isManager = isManagerForOwner(clientContext, options);

  if (!isOwner && !isManager) {
    return false;
  }

  if (options.requireSubscription && options.sessionId && !isOwner) {
    return clientContext.sessionSubscriptions.has(options.sessionId);
  }

  return true;
};

const broadcastToAuthorizedClients = (message, options = {}) => {
  let count = 0;

  wss.clients.forEach((client) => {
    const context = websocketClients.get(client);
    if (client.readyState !== WebSocket.OPEN) {
      return;
    }

    if (!canReceiveBroadcast(context, options)) {
      return;
    }

    safeSend(client, message);
    count += 1;
  });

  if (count > 0) {
    console.log(`WS broadcast sent to ${count} authorized client(s)`);
  }
};

const authorizeSessionSubscription = async (context, sessionId) => {
  const session = await prisma.session.findUnique({
    where: { id: sessionId },
    select: {
      id: true,
      userId: true,
      user: {
        select: {
          coachId: true,
        },
      },
    },
  });

  if (!session) {
    return { allowed: false, reason: 'Session non trouvée' };
  }

  const isOwner = session.userId === context.userId;
  const isManager = context.role === 'COACH' && session.user.coachId === context.userId;
  const hasAdminScope = isAdmin(context.role);

  if (!isOwner && !isManager && !hasAdminScope) {
    return { allowed: false, reason: 'Accès interdit à cette session' };
  }

  return {
    allowed: true,
    ownerUserId: session.userId,
    managerUserId: session.user.coachId || null,
  };
};

const endSession = async (sessionId, summary = {}) => {
  try {
    const wsSession = activeWebSocketSessions.get(sessionId);

    if (!wsSession) {
      return;
    }

    const endTime = new Date();
    const duration = Math.floor((endTime.getTime() - wsSession.startTime.getTime()) / 1000);

    const existingSession = await prisma.session.findUnique({
      where: { id: sessionId },
      select: { id: true, endTime: true },
    });

    if (existingSession && !existingSession.endTime) {
      await prisma.session.update({
        where: { id: sessionId },
        data: {
          endTime,
          duration,
        },
      });
    }

    if (wsSession.ws.readyState === WebSocket.OPEN) {
      safeSend(wsSession.ws, {
        type: 'session_ended',
        sessionId,
        duration,
        dataPointsCount: wsSession.dataPointsCount,
        message: 'Session terminée avec succès',
      });
    }

    const ownerContext = websocketClients.get(wsSession.ws);
    if (ownerContext && ownerContext.currentSessionId === sessionId) {
      ownerContext.currentSessionId = null;
      websocketClients.set(wsSession.ws, ownerContext);
    }

    broadcastToAuthorizedClients(
      {
        type: 'session_ended',
        sessionId,
        duration,
        summary,
      },
      {
        ownerUserId: wsSession.userId,
        managerUserId: wsSession.managerUserId,
        sessionId,
        requireSubscription: false,
      }
    );

    activeWebSocketSessions.delete(sessionId);
  } catch (error) {
    console.error('WS endSession error:', error.message);
  }
};

wss.on('connection', (ws, req) => {
  const securityReq = buildWsSecurityRequest(req);
  const context = {
    isAuthenticated: false,
    userId: null,
    role: null,
    clientType: 'web',
    currentSessionId: null,
    sessionSubscriptions: new Set(),
  };

  websocketClients.set(ws, context);

  const authTimeout = setTimeout(() => {
    if (context.isAuthenticated) {
      return;
    }

    logSecurityEvent('ws_auth_timeout', securityReq, {});
    safeSend(ws, {
      type: 'error',
      message: 'Authentification requise',
    });
    ws.close(4401, 'Authentication timeout');
  }, config.ws.authTimeoutMs);

  ws.on('message', async (rawMessage) => {
    let data;
    try {
      data = JSON.parse(rawMessage.toString());
    } catch (error) {
      safeSend(ws, {
        type: 'error',
        message: 'Message JSON invalide',
      });
      return;
    }

    try {
      if (data.type === 'auth') {
        if (!data.token) {
          safeSend(ws, {
            type: 'auth_response',
            success: false,
            message: 'Token manquant',
          });
          return;
        }

        const decoded = verifyAccessToken(data.token);

        const user = await prisma.user.findUnique({
          where: { id: decoded.userId || decoded.sub },
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            role: true,
          },
        });

        if (!user) {
          throw new Error('USER_NOT_FOUND');
        }

        const requestedClientType = data.clientType === 'device' ? 'device' : 'web';
        if (requestedClientType === 'device' && user.role !== 'ATHLETE') {
          logSecurityEvent('ws_device_auth_role_denied', securityReq, {
            userId: user.id,
            role: user.role,
          });
          safeSend(ws, {
            type: 'auth_response',
            success: false,
            message: 'Seuls les profils ATHLETE peuvent connecter un dispositif',
          });
          ws.close(4403, 'Forbidden role for device');
          return;
        }

        context.isAuthenticated = true;
        context.userId = user.id;
        context.role = user.role;
        context.clientType = requestedClientType;
        websocketClients.set(ws, context);
        clearTimeout(authTimeout);

        safeSend(ws, {
          type: 'auth_response',
          success: true,
          message: 'Authentification réussie',
          user: {
            id: user.id,
            email: user.email,
            firstName: user.firstName,
            lastName: user.lastName,
            role: user.role,
          },
        });
        return;
      }

      if (!context.isAuthenticated) {
        safeSend(ws, {
          type: 'error',
          message: 'Non authentifié. Envoyez un message type="auth".',
        });
        return;
      }

      if (data.type === 'subscribe_session') {
        const sessionId = data.sessionId;
        if (!sessionId) {
          safeSend(ws, {
            type: 'error',
            message: 'sessionId manquant',
          });
          return;
        }

        const permission = await authorizeSessionSubscription(context, sessionId);
        if (!permission.allowed) {
          safeSend(ws, {
            type: 'error',
            message: permission.reason,
          });
          return;
        }

        context.sessionSubscriptions.add(sessionId);
        websocketClients.set(ws, context);

        safeSend(ws, {
          type: 'subscription_updated',
          success: true,
          sessionId,
        });
        return;
      }

      if (data.type === 'unsubscribe_session') {
        const sessionId = data.sessionId;
        if (sessionId) {
          context.sessionSubscriptions.delete(sessionId);
          websocketClients.set(ws, context);
        }

        safeSend(ws, {
          type: 'subscription_updated',
          success: true,
          sessionId,
          subscribed: false,
        });
        return;
      }

      if (data.type === 'create_session') {
        if (context.role !== 'ATHLETE') {
          safeSend(ws, {
            type: 'error',
            message: 'Seuls les ATHLETE peuvent crÃ©er une session device',
          });
          return;
        }

        context.clientType = 'device';
        websocketClients.set(ws, context);

        const session = await prisma.session.create({
          data: {
            userId: context.userId,
            activityType: data.activityType || 'RUNNING',
            notes: data.notes || 'Session ESP32 temps réel',
          },
          include: {
            user: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                coachId: true,
              },
            },
          },
        });

        context.currentSessionId = session.id;
        websocketClients.set(ws, context);

        activeWebSocketSessions.set(session.id, {
          ws,
          userId: context.userId,
          managerUserId: session.user.coachId || null,
          sessionId: session.id,
          startTime: new Date(),
          dataPointsCount: 0,
        });

        safeSend(ws, {
          type: 'session_created',
          sessionId: session.id,
          message: 'Session créée avec succès',
          session,
        });

        broadcastToAuthorizedClients(
          {
            type: 'session_started',
            sessionId: session.id,
            user: session.user,
            activityType: session.activityType,
          },
          {
            ownerUserId: context.userId,
            managerUserId: session.user.coachId || null,
            sessionId: session.id,
            requireSubscription: false,
          }
        );
        return;
      }

      if (data.type === 'sensor_data') {
        if (context.role !== 'ATHLETE') {
          safeSend(ws, {
            type: 'error',
            message: 'Seuls les ATHLETE peuvent envoyer des donnÃ©es capteur',
          });
          return;
        }

        context.clientType = 'device';
        websocketClients.set(ws, context);

        const sessionId = context.currentSessionId || data.sessionId;
        if (!sessionId) {
          safeSend(ws, {
            type: 'error',
            message: 'Aucune session active pour cette connexion',
          });
          return;
        }

        const session = await prisma.session.findFirst({
          where: {
            id: sessionId,
            userId: context.userId,
          },
          select: {
            id: true,
          },
        });

        if (!session) {
          safeSend(ws, {
            type: 'error',
            message: 'Session non trouvée',
          });
          return;
        }

        const sensorData = await prisma.sensorData.create({
          data: {
            sessionId,
            heartRate: toNullableFloat(data.heartRate),
            temperature: toNullableFloat(data.temperature),
            spo2: toNullableFloat(data.spo2),
            latitude: toNullableFloat(data.latitude),
            longitude: toNullableFloat(data.longitude),
            altitude: toNullableFloat(data.altitude),
            speed: toNullableFloat(data.speed),
            totalDistance: toNullableFloat(data.totalDistance),
            elevationGain: toNullableFloat(data.elevationGain),
            ecgValue: toNullableFloat(data.ecgValue),
            ecgLeadsOff: toNullableInt(data.ecgLeadsOff),
            heartZone: toNullableInt(data.heartZone),
            cardioScore: toNullableInt(data.cardioScore),
            vfc: toNullableFloat(data.vfc),
          },
        });

        const wsSession = activeWebSocketSessions.get(sessionId);
        if (wsSession) {
          wsSession.dataPointsCount += 1;
          activeWebSocketSessions.set(sessionId, wsSession);
        }

        safeSend(ws, {
          type: 'data_received',
          success: true,
          timestamp: sensorData.timestamp,
        });

        broadcastToAuthorizedClients(
          {
            type: 'live_sensor_data',
            sessionId,
            data: {
              id: sensorData.id,
              heartRate: sensorData.heartRate,
              temperature: sensorData.temperature,
              spo2: sensorData.spo2,
              latitude: sensorData.latitude,
              longitude: sensorData.longitude,
              altitude: sensorData.altitude,
              speed: sensorData.speed,
              totalDistance: sensorData.totalDistance,
              elevationGain: sensorData.elevationGain,
              ecgValue: sensorData.ecgValue,
              ecgLeadsOff: sensorData.ecgLeadsOff,
              heartZone: sensorData.heartZone,
              cardioScore: sensorData.cardioScore,
              vfc: sensorData.vfc,
              timestamp: sensorData.timestamp,
            },
          },
          {
            ownerUserId: context.userId,
            managerUserId: wsSession?.managerUserId || null,
            sessionId,
            requireSubscription: true,
          }
        );
        return;
      }

      if (data.type === 'end_session') {
        if (context.role !== 'ATHLETE') {
          safeSend(ws, {
            type: 'error',
            message: 'Seuls les ATHLETE peuvent terminer une session device',
          });
          return;
        }

        const sessionId = context.currentSessionId || data.sessionId;
        if (!sessionId) {
          safeSend(ws, {
            type: 'error',
            message: 'Aucune session active',
          });
          return;
        }

        await endSession(sessionId, data.summary || {});
        context.currentSessionId = null;
        websocketClients.set(ws, context);
        return;
      }

      safeSend(ws, {
        type: 'error',
        message: 'Type de message non supporté',
      });
    } catch (error) {
      logSecurityEvent('ws_message_error', securityReq, {
        error: error.message,
      });
      safeSend(ws, {
        type: 'error',
        message: 'Erreur lors du traitement du message',
      });
    }
  });

  ws.on('close', async () => {
    clearTimeout(authTimeout);
    const existingContext = websocketClients.get(ws);
    websocketClients.delete(ws);

    if (existingContext?.currentSessionId) {
      await endSession(existingContext.currentSessionId, { reason: 'Déconnexion inattendue' });
    }
  });

  ws.on('error', (error) => {
    logSecurityEvent('ws_transport_error', securityReq, {
      error: error.message,
    });
  });

  safeSend(ws, {
    type: 'welcome',
    message: 'Connecté au serveur WebSocket Brassard IoT',
    authTimeoutMs: config.ws.authTimeoutMs,
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('='.repeat(60));
  console.log(`Serveur Brassard IoT démarré sur le port ${PORT}`);
  console.log(`Environnement: ${config.nodeEnv}`);
  console.log(`API HTTP: http://localhost:${PORT}`);
  console.log(`WebSocket: ws://localhost:${PORT}/ws`);
  console.log('='.repeat(60));
});

async function shutdown() {
  console.log('\nArrêt du serveur en cours...');
  console.log(`Fermeture de ${activeWebSocketSessions.size} session(s) active(s)`);

  for (const [sessionId] of activeWebSocketSessions.entries()) {
    await endSession(sessionId, { reason: 'Arrêt du serveur' });
  }

  wss.close(() => {
    console.log('WebSocket fermé');
  });

  server.close(async () => {
    await prisma.$disconnect();
    console.log('Base de données déconnectée');
    console.log('Serveur arrêté proprement');
    process.exit(0);
  });

  setTimeout(() => {
    console.error('Arrêt forcé après timeout');
    process.exit(1);
  }, 10000);
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

module.exports = { server, wss };

