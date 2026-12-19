# Blue Core Control

Es la fusión de tus tres sistemas en un solo panel:

- **Gestor de Licencias** (adminlicencias1). Es la base: tiene el servidor que bloquea las apps de tus clientes, la configuración remota, los reportes y el rendimiento.
- **CRM de Claude.** Aporta clientes, cobros, semáforo de vencimientos, finanzas y la importación de tus datos.
- **NFC & Licencias CRM** (adminlicencias2). De aquí salen los recordatorios por WhatsApp por etapas, los datos según el tipo de producto y la facturación.

## Qué hay dentro

| Sección | Qué hace |
|---|---|
| **Finanzas** | Es la pantalla de inicio. Muestra tu ingreso fijo mensual y anual, y lo cobrado por mes, por marca y por producto. También de dónde llegan tus clientes, altas y bajas, ticket promedio, valor de vida, satisfacción y la barra de tu meta anual. Tiene un botón para descargar el reporte del mes. |
| **Clientes** | Tus clientes de Nuvix, Gestix, Conectix y Blue Core, con el semáforo: al día, por vencer, en gracia o para suspender. Cada cliente tiene su ficha con pagos, historial de la licencia y botones para suspender o reactivar. |
| **Pagos** | Registro de cobros: mensualidades, pagos únicos y ventas sueltas, con su factura. Se descarga en CSV. |
| **Recordatorios** | A quién le toca mensaje de WhatsApp hoy: 7 días antes, 3 días antes, el día de pago, en gracia y al suspender. |
| **Licencias técnicas** | El gestor original: apps base, claves, configuración remota, reportes de fallos, facturación técnica y rendimiento. |
| **Ajustes** | Tus datos de banco, la meta anual, los textos de los mensajes, el catálogo con precios y la importación desde el CRM de Claude. |

## Cómo funciona el bloqueo

1. Al dar de alta un cliente con **licencia**, se crea su **clave** (por ejemplo `BC-7K2M-QX9P-4HDW`). La ves en su ficha.
2. La app del cliente pregunta al abrir: `GET /api/config/SU-CLAVE`.
3. Con su pago al día, la respuesta es `ok: true`. Con 1 a 4 días de atraso, sigue funcionando y recibe `graceDaysLeft` con los días que le quedan.
4. **Con 5 días o más de atraso**, o si lo suspendiste a mano, la respuesta es **403 `suspended`** y la app se bloquea.
5. Cuando registras su pago, la licencia **se reactiva sola** y la fecha avanza un mes, seis o un año, según su periodo.
6. Cada vez que entras al panel, revisa los vencimientos y suspende a quien lleve 5 días sin pagar. Todo queda en el historial del cliente.

## Seguridad

- Solo entran **brianturambar@gmail.com** y **brianguzman1209@gmail.com**, con Google. Esos correos están en `src/firebase.ts` y en `firestore.rules`. Si cambias uno, cámbialo en los dos archivos.
- `firestore.rules` cierra todo. Las apps de clientes solo pueden leer una licencia si conocen su clave exacta, y nunca pueden listar.
- Se quitaron los datos de demostración y la ruta `/api/seed`.
- Se quitó la librería de Gemini, que el gestor no usaba.

## Cómo subirla

**Opción A: GitHub, lo recomendado.**
1. Crea un repositorio nuevo en GitHub. Puede ser privado.
2. Sube todo el contenido de esta carpeta, respetando las subcarpetas. Desde la web: "Add file", luego "Upload files", y arrastras la carpeta.
3. En AI Studio, importa ese repositorio.

**Opción B: el mismo proyecto del gestor en AI Studio.** Como esta app nació de adminlicencias1, usa el **mismo Firebase**. Si logras reemplazar sus archivos, conservas su base de datos.

## Después de subirla (una sola vez)

1. **Publica las reglas.** En la consola de Firebase, abre el proyecto `forward-bulwark-xbndl`. Ve a Firestore Database, elige la base de datos del gestor y abre la pestaña **Reglas**. Pega el contenido de `firestore.rules` y dale **Publicar**. AI Studio a veces lo hace solo; revisa que sí estén.
2. **Activa Google como método de inicio de sesión.** En Authentication, Sign-in method, habilita **Google**.
3. **Autoriza el dominio.** En Authentication, Settings, Authorized domains, agrega el dominio de tu app publicada (el que termina en `.run.app`).
4. Entra al panel, ve a **Ajustes** y llena tus datos de banco y tu meta.
5. Pasa tus datos del CRM de Claude. En el CRM, usa "Copiar CSV" en Clientes y pégalo en **Ajustes, Importar, Clientes**. Luego haz lo mismo con Pagos.

## Archivos principales

```
server.ts                  servidor: /api/config/:clave, /api/reports, /api/health
firestore.rules            reglas de seguridad
src/main.tsx               arranca el panel
src/bc/Shell.tsx           inicio de sesión y menú
src/bc/Finanzas.tsx        análisis financiero
src/bc/Clientes.tsx        clientes y ficha
src/bc/Pagos.tsx           pagos
src/bc/Recordatorios.tsx   recordatorios por WhatsApp
src/bc/Ajustes.tsx         ajustes, mensajes, catálogo e importación
src/bc/modals.tsx          formularios de cliente, pago y WhatsApp
src/bc/logic.ts            fechas, semáforo, mensajes y CSV
src/bc/data.ts             lectura y escritura en Firestore
src/bc/catalog.ts          marcas, productos, precios y campos por producto
src/App.tsx + components/  sección Licencias técnicas (el gestor original)
```

## Probado

- Compila sin errores (`tsc`) y el build de producción sale bien.
- El servidor se probó con una base de datos simulada:
  - Una licencia al día responde 200.
  - Con 2 días de atraso responde 200, con 3 días de gracia restantes.
  - Con 6 días de atraso responde 403 suspended.
  - Una licencia suspendida a mano responde 403.
  - Una clave que no existe responde 404.
  - Un reporte se crea con 201.
- El panel se recorrió completo en computadora y celular sin errores:
  - Alta de cliente con licencia, con precio del catálogo y bienvenida por WhatsApp.
  - Venta de pago único.
  - Suspensión automática por atraso.
  - Cobro con reactivación y mensaje de gracias.
  - Finanzas e importación sin duplicados.
