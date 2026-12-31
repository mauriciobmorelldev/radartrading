# Radar BTCUSDT
Simulación privada sobre velas públicas de futuros de un minuto. Cinco cuentas independientes. No envía órdenes ni requiere credenciales de Binance. El pronóstico de una vela no forma parte de la simulación. El motor evalúa velas cerradas y reproduce las operaciones desde la fecha de cada cuenta.

## Operación
Node 24. Ejecutar npm ci y npm test. Vercel sirve el panel y la ruta /estado con autenticación básica sobre HTTPS. Usuario radar, contraseña aleatoria verificada mediante un resumen SHA-256. Para otra instalación configurar RADAR_PASSWORD con un secreto aleatorio de alta entropía desde el entorno de producción. No publicar el secreto. La ruta /sync solo devuelve la hora de corte y vigencia de los datos.

El panel consulta después de cada cambio de minuto. La caché es descartable. inicio.gz contiene la ventana inicial de mercado y las fechas de inicio. La aplicación recupera las siguientes velas y financiación de Binance y reconstruye los saldos desde cero. Si el historial crece demasiado para una función, habrá que consolidar los datos o migrar a almacenamiento persistente. Las notificaciones del navegador requieren la pestaña abierta. La exportación incluye hasta los últimos 500 cierres por cuenta.

La quinta cuenta reduce a 90 minutos la vigencia de la orden límite de Impulso, conservando la salida máxima de 16 horas tras la ejecución. Las cifras simuladas no garantizan rendimientos futuros.
Vercel Queues encadena tareas cada cinco minutos en producción, con arranque desde el panel y respaldo diario en /sync. El indicador de segundo plano informa la última ejecución confirmada por el consumidor. El seguimiento no garantiza puntualidad ni disponibilidad continua.

## Binance Futures Demo

El panel Binance Futures · DEMO se abre debajo de Cuenta única. Usá Comprobar conexión para consultar la cotización pública. La clave y el secreto nunca se cargan en el navegador del radar.

1. Creá una clave HMAC de [Binance Demo Trading](https://www.binance.com/en/support/faq/detail/9be58f73e5e14338809e3b705b9687dd) para Futuros USDⓈ-M con permisos de consulta y operación demo. No uses claves de producción. Quien acceda al radar podrá solicitar operaciones de prueba si habilitás el envío.
2. En Vercel, proyecto radartrading, Settings → Environment Variables, entorno Production, guardá BINANCE_DEMO_KEY y BINANCE_DEMO_SECRET como Sensitive. Volvé a desplegar. Verificá la consulta autenticada desde radar.maumorelldev.com. Para activar el envío agregá BINANCE_DEMO_ENABLED=true y volvé a desplegar. Para bloquearlo, quitá esa variable y desplegá otra vez. Para revocar el acceso de inmediato, revocá la clave en Binance Demo.
3. Configurá BTCUSDT unidireccional a 25× en Demo. El módulo no modifica la configuración. Usá la cuenta de prueba sin posiciones ni órdenes BTCUSDT previas. Evitá operar desde otras pestañas o aplicaciones al mismo tiempo. El control de duplicados consulta Binance y bloquea envíos concurrentes dentro del mismo proceso, sin garantía de exclusión entre distintas instancias.
4. Con una señal pendiente vigente o abierta hace menos de tres minutos, comprobá la conexión, elegí la señal y revisá los niveles. El tamaño proviene de la cuenta única simulada, no del saldo externo. El riesgo mostrado usa los costos del simulador. Una entrada inmediata puede pagar tarifa taker y los resultados del exchange pueden diferir. El servidor vuelve a calcular la orden. La revisión dura hasta 45 segundos y se confirma escribiendo CONFIRMAR DEMO y pulsando Enviar.
5. La entrada LIMIT FOK solo se ejecuta completa al precio indicado o mejor. La cotización Demo puede diferir de la del gráfico. Tras ejecutar, se envían SL y TP condicionales reduceOnly a mercado, disparados por precio de contrato. No son atómicos. Ante rechazo de protección se intenta cerrar a mercado. Si hay incertidumbre, revisá de inmediato posición e historial en Binance Demo antes de repetir. No hay cancelación automática de la protección restante, seguimiento del trailing, salida por horario ni sincronización de saldos. Comprobar conexión actualiza el estado manualmente.

El servidor solo admite demo-fapi.binance.com. Probar con node smoke.cjs y node binance-demo.test.cjs. Las pruebas del flujo de órdenes usan respuestas simuladas sin enviar órdenes externas.
