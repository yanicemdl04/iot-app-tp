const getDefaultWsUrl = () => {
  if (import.meta.env.VITE_WS_URL) {
    return import.meta.env.VITE_WS_URL;
  }

  if (typeof window === 'undefined') {
    return 'ws://localhost:3000/ws';
  }

  const isLocalFrontend =
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1';

  if (isLocalFrontend && ['5173', '4173'].includes(window.location.port)) {
    return 'ws://localhost:3000/ws';
  }

  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
};

const WS_URL = getDefaultWsUrl();

class WebSocketService {
  constructor() {
    this.ws = null;
    this.isConnected = false;
    this.isAuthenticated = false;
    this.reconnectAttempts = 0;
    this.maxReconnectAttempts = 5;
    this.reconnectDelay = 3000;
    this.listeners = new Map();
    this.reconnectTimer = null;
    this.shouldReconnect = true;
  }

  getAccessToken() {
    return localStorage.getItem('auth_token');
  }

  connect() {
    if (
      this.ws?.readyState === WebSocket.OPEN ||
      this.ws?.readyState === WebSocket.CONNECTING
    ) {
      console.log('WebSocket deja connecte/en cours de connexion');
      return;
    }

    const token = this.getAccessToken();
    if (!token) {
      console.warn('Token auth manquant: connexion WebSocket annulee');
      this.emit('auth_missing', {});
      return;
    }

    this.shouldReconnect = true;

    try {
      console.log('Connexion au WebSocket:', WS_URL);
      this.ws = new WebSocket(WS_URL);

      this.ws.onopen = () => {
        console.log('WebSocket connecte');
        this.isConnected = true;
        this.isAuthenticated = false;
        this.reconnectAttempts = 0;
        this.emit('socket_open', { timestamp: new Date() });

        this.send('auth', {
          token,
          clientType: 'web',
        });
      };

      this.ws.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data);
          console.log('Message WebSocket recu:', message.type);

          if (message.type === 'auth_response') {
            if (message.success) {
              this.isAuthenticated = true;
              this.emit('connected', { timestamp: new Date(), user: message.user });
              this.emit('authenticated', message);
            } else {
              this.isAuthenticated = false;
              this.shouldReconnect = false;
              this.emit('auth_failed', message);
              this.disconnect(4001, 'Authentication failed');
            }
          }

          this.emit(message.type, message);
          this.emit('message', message);
        } catch (error) {
          console.error('Erreur parsing message WebSocket:', error);
        }
      };

      this.ws.onclose = (event) => {
        console.log('WebSocket deconnecte', event.code, event.reason);
        this.isConnected = false;
        this.isAuthenticated = false;
        this.ws = null;

        this.emit('disconnected', {
          code: event.code,
          reason: event.reason,
        });

        if (event.code === 4401 || event.code === 4001 || event.code === 4403) {
          this.shouldReconnect = false;
        }

        if (this.shouldReconnect && this.reconnectAttempts < this.maxReconnectAttempts) {
          this.reconnectAttempts += 1;
          console.log(
            `Tentative de reconnexion ${this.reconnectAttempts}/${this.maxReconnectAttempts} dans ${this.reconnectDelay / 1000}s...`
          );

          this.reconnectTimer = setTimeout(() => {
            this.connect();
          }, this.reconnectDelay);
        } else if (!this.shouldReconnect || this.reconnectAttempts >= this.maxReconnectAttempts) {
          if (this.reconnectAttempts >= this.maxReconnectAttempts) {
            console.error('Nombre maximal de tentatives de reconnexion atteint');
            this.emit('reconnect_failed', {});
          }
        }
      };

      this.ws.onerror = (error) => {
        console.error('Erreur WebSocket:', error);
        this.emit('error', { error });
      };
    } catch (error) {
      console.error('Erreur lors de la connexion WebSocket:', error);
    }
  }

  send(type, data = {}) {
    if (!this.isConnected || this.ws?.readyState !== WebSocket.OPEN) {
      console.warn('WebSocket non connecte, envoi impossible');
      return false;
    }

    if (type !== 'auth' && !this.isAuthenticated) {
      console.warn('WebSocket non authentifie, envoi refuse');
      return false;
    }

    try {
      const message = JSON.stringify({ type, ...data });
      this.ws.send(message);
      return true;
    } catch (error) {
      console.error('Erreur envoi message:', error);
      return false;
    }
  }

  on(eventType, callback) {
    if (!this.listeners.has(eventType)) {
      this.listeners.set(eventType, []);
    }
    this.listeners.get(eventType).push(callback);
    return () => this.off(eventType, callback);
  }

  off(eventType, callback) {
    if (!this.listeners.has(eventType)) return;

    const callbacks = this.listeners.get(eventType);
    const index = callbacks.indexOf(callback);

    if (index > -1) {
      callbacks.splice(index, 1);
    }
  }

  emit(eventType, data) {
    if (!this.listeners.has(eventType)) return;

    const callbacks = this.listeners.get(eventType);
    callbacks.forEach((callback) => {
      try {
        callback(data);
      } catch (error) {
        console.error(`Erreur callback ${eventType}:`, error);
      }
    });
  }

  disconnect(code = 1000, reason = 'Deconnexion volontaire') {
    this.shouldReconnect = false;

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    if (this.ws) {
      console.log('Fermeture connexion WebSocket');
      this.ws.close(code, reason);
      this.ws = null;
    }

    this.isConnected = false;
    this.isAuthenticated = false;
  }

  get connected() {
    return this.isConnected && this.ws?.readyState === WebSocket.OPEN;
  }
}

const wsService = new WebSocketService();

export default wsService;
export { WebSocketService };
