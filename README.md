# Radar BTCUSDT
Simulación privada sobre velas públicas de futuros de un minuto. Cinco cuentas independientes. No envía órdenes ni requiere credenciales de Binance. El pronóstico de una vela no forma parte de la simulación. El motor evalúa velas cerradas y reproduce las operaciones desde la fecha de cada cuenta.

## Operación
Node 24. Ejecutar npm ci y npm test. Vercel sirve el panel y la ruta /estado con autenticación básica sobre HTTPS. Usuario radar, contraseña aleatoria verificada mediante un resumen SHA-256. Para otra instalación configurar RADAR_PASSWORD con un secreto aleatorio de alta entropía desde el entorno de producción. No publicar el secreto. La ruta /sync solo devuelve la hora de corte y vigencia de los datos.

El panel consulta después de cada cambio de minuto. La caché es descartable. inicio.gz contiene la ventana inicial de mercado y las fechas de inicio. La aplicación recupera las siguientes velas y financiación de Binance y reconstruye los saldos desde cero. Si el historial crece demasiado para una función, habrá que consolidar los datos o migrar a almacenamiento persistente. Las notificaciones del navegador requieren la pestaña abierta. La exportación incluye hasta los últimos 500 cierres por cuenta.

La quinta cuenta reduce a 90 minutos la vigencia de la orden límite de Impulso, conservando la salida máxima de 16 horas tras la ejecución. Las cifras simuladas no garantizan rendimientos futuros.
Vercel Queues encadena tareas cada cinco minutos en producción, con arranque desde el panel y respaldo diario en /sync. El indicador de segundo plano informa la última ejecución confirmada por el consumidor. El seguimiento no garantiza puntualidad ni disponibilidad continua.
