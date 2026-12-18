# Gepres Design en WhatsApp

El asistente pertenece a Gepres Design. Gastos es el servicio disponible para gestionar ingresos, gastos y bolsillo. La versión de GIYC-11 se publicó el 15 de diciembre de 2026.

## Perfil comercial publicado

- **Nombre de la marca** · Gepres Design. El nombre registrado de la línea sigue siendo Gepres.
- **Foto** · [Avatar cuadrado para recorte circular](../public/gepres-asistente.png).
- **Descripción** · Soy el asistente de Gepres Design. Con Gastos puedes registrar y consultar tus gastos por WhatsApp.
- **Información breve** · Gestiona tus gastos desde WhatsApp. Escribe «ayuda» para empezar.
- **Enlace de Gastos** · [Conectar mi WhatsApp](https://expense-app-gepres.web.app/configuracion?tab=whatsapp).
- **Categoría** · Se conservó Servicios profesionales.

## Publicación del 15 de diciembre de 2026

Firebase Hosting sirve la versión `2b18f79c79c85d27` en el [sitio principal](https://expense-app-gepres.web.app/). La anterior fue `0c4f127ba29f9ed3`. Las reglas publicadas coinciden con `firestore.rules`. Se actualizaron `metaWebhook`, `processWhatsAppQueue` y `reprocessPendingQueue`. En esa fecha el receptor histórico de Twilio aún estaba activo.

La API de Vercel usa el despliegue `dpl_Fjyn9WZsf1h8Ud9UnkLhFet7gZc6`. Para reproducirlo, conservar `WHATSAPP_PROVIDER=both` en la API y las funciones. Las funciones mantienen el identificador de la línea comercial y los secretos de los dos canales en Secret Manager. El acceso temporal del piloto se limita a su origen y vence el 22 de diciembre. Las variables de Vercel de esta publicación se definieron al desplegar.

Se comprobaron los archivos públicos, la salud de la API, el receptor con un lote firmado vacío y las reglas de sugerencias. La visión y la transcripción procesaron archivos ficticios con los servicios reales, fuera de la cola de producción. El seguimiento de las pruebas desde el teléfono está en GIYC-11.

## Actualización del 16 de diciembre de 2026

Meta es el canal operativo. Al iniciar el vínculo, la web prepara un saludo con el código temporal. La API almacena su huella y la confirmación debe llegar desde la línea autorizada en diez minutos. Al desvincular desde la web, la API cancela el acceso y puede encolar una despedida si queda tiempo dentro de las 24 horas posteriores al último mensaje. El bot descarta la despedida si la línea ya volvió a vincularse.

### Volver a vincular y recargar la página

El saludo preparado por la web usa texto sin emojis. El receptor también admite la plantilla anterior cuando WhatsApp muestra «�» en lugar de sus emojis. La validación del código, del teléfono remitente y del plazo sigue siendo obligatoria.

Mientras la solicitud está vigente, la pestaña conserva el teléfono y el vencimiento por usuario. Al recargar, la web vuelve a esperar la confirmación del servidor para ese mismo número. Si ya enviaste el mensaje, espera la confirmación. Si aún no lo enviaste, pulsa **Generar otro código** y envía el nuevo mensaje desde el número indicado. El código anterior queda invalidado. La web no guarda el código en el almacenamiento de la sesión.

## Modelos de WhatsApp

Administración → Consumo IA gestiona la selección de los dos procesadores desde el catálogo compartido. Las credenciales se mantienen en Secret Manager.

| Grupo | Predeterminado | Uso |
|---|---|---|
| `wa_transcribe` | `gpt-transcribe` | Transcribir la nota de voz en español, con términos como Yape y Plin. |
| `wa_primary` | `claude-sonnet-5-5` | Interpretar frases que las reglas de Gastos no resuelven. |
| `wa_vision` | `claude-haiku-5-5` | Leer los datos del comprobante antes de combinarlo con el comentario de WhatsApp. |
| `wa_helper` | `claude-haiku-5-5` | Clasificar el gasto cuando hace falta ayuda. |

La voz pasa primero por GPT-Transcribe. Gastos recibe el texto y prepara el registro para revisión. Por ejemplo, al dictar «Gasté 25 soles en almuerzo con Yape», comprueba que en **Pago** aparezca **yape (banco)** aunque la preferencia habitual sea efectivo. Cancela para ensayar sin guardar. Si confirmas el gasto, se registra en la cuenta elegida de Gastos.

Un cambio de selección se aplica en la siguiente consulta. Para añadir un identificador nuevo, actualiza la biblioteca y comprueba el mismo paquete en la API y ambos procesadores.

## Cómo comprobar los recorridos

| Mensaje o acción | Resultado esperado |
|---|---|
| Vincular desde la app y escribir «hola» o «ayuda» | La bienvenida identifica a Gepres Design y presenta Gastos. Hay botones y una alternativa escrita. |
| Usar cuenta Negocio | El siguiente registro utiliza esa cuenta durante 30 minutos. «cuenta principal» limpia la selección. |
| Configurar pago → Yape → 12 comida del bolsillo | La indicación explícita descuenta del efectivo aunque Yape sea el método habitual. |
| Gasté en comida 35.90 el 03-11-26 a las 8:14pm | Importe 35.90 y fecha local 3 de noviembre de 2026, 20:14. |
| Retirar 50 → confirmar | Banco menos 50 y bolsillo más 50. El total no cambia. |
| Depositar 20 → confirmar | Bolsillo menos 20 y banco más 20. |
| Abonar 100 al bolsillo → confirmar | Solo efectivo aumenta en 100. Sin destino, el ingreso va al banco. |
| Foto con comentario «abono al bolsillo» | Toma el importe del comprobante y pide confirmar un ingreso. |
| Foto con importe distinto en el comentario | Avisa de la discrepancia. Revisa el monto propuesto antes de confirmar. |
| Audio con un gasto | Devuelve la transcripción y pide confirmación antes de guardar. |
| Mejora agregar filtros por tienda → confirmar | Se guarda el texto en la bandeja de administración con un código de seguimiento. |
| Desvincular en la web | Se cancela la autorización de la línea y se conserva el historial financiero. |

Ningún comando bancario ejecuta operaciones con una entidad financiera. Las acciones con vista previa vencen en 10 minutos. Un mensaje nuevo puede sustituir la operación pendiente. Una pulsación antigua no confirma la propuesta nueva.

## Operación

La versión requiere las funciones del bot, la API, la web y reglas de Firestore para la bandeja de sugerencias. Los borradores se guardan en `whatsapp_actions` y únicamente se consumen desde las funciones. Los reportes se guardan en `whatsapp_feedback`. Solo administración puede leerlos y cambiar su estado. El plazo de confirmación de un borrador es independiente de su conservación física en Firestore.

En el repositorio de funciones, ejecutar `npm test` y después `node ops/check-gepres-flow.cjs` con `FIRESTORE_EMULATOR_HOST` apuntando al emulador local en 127.0.0.1. La prueba usa el proyecto aislado `demo-gepres-flow`, con respuestas simuladas de Meta, visión y voz. Completar las pruebas con adjuntos reales y una cuenta de ensayo antes de dar por validado el servicio externo.

En el repositorio web, cargar `firestore.rules` en ese emulador y ejecutar `node scripts/check-whatsapp-rules.mjs` con la misma variable de entorno. La prueba verifica el acceso de visitantes, usuarios y administradores. Ningún cliente puede consultar o cambiar las propuestas privadas. Solo administración puede leer las sugerencias y modificar su estado, conservando el texto original.

## Archivo de identidad visual

Avatar generado con la herramienta integrada de generación de imágenes. Instrucción utilizada en la generación original

> Create one final square 1:1 WhatsApp Business avatar for Gepres Design, a general digital assistant whose first service is personal expense management. Professional, memorable flat vector identity. A bold ivory rounded geometric capital G whose circular silhouette has a chat bubble tail at bottom left. Integrate a small bright mint 4-point sparkle into the open upper right counter of the G, with clear negative space. Deep ink petrol teal full bleed background #073C42. Single centered logo, heavy smooth consistent strokes, sophisticated geometry, optical centering, iconic, friendly and extremely legible at 32 pixels. The whole mark including sparkle and tail sits in the central 68% of the square, safe for circular cropping. No words, no secondary letters, no money, no phone, no robot, no border, no other elements, no mockup, no gradients, no textures or shadows. Deliver the final single logo asset edge to edge.
