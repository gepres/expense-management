# Cuentas y métodos de pago en WhatsApp

Revisión del 17 de diciembre de 2026. Se probaron los cambios en local con datos ficticios.

## Qué elige la persona

Al crear o editar una cuenta de **Banco** o **Tarjeta**, «Tipo de tarjeta» permite elegir **Débito**, **Crédito** o **Sin especificar**. No hace falta guardar el número de la tarjeta. La modalidad puede quitarse. El cambio conserva los gastos, los saldos y las conciliaciones.

La cuenta activa decide dónde registrar el gasto. El método identifica cómo se pagó. Elegir «Crédito» ayuda a identificar el método, pero el modelo actual sigue descontando del banco los pagos que no son en efectivo. El límite es informativo. El sistema no lleva una deuda independiente ni genera cuotas.

## Qué sucede al escribir al bot

| Situación | Resultado |
| --- | --- |
| «35 taxi con tarjeta» y la cuenta indica débito | Usa el método de débito si hay una única coincidencia en el catálogo. |
| La cuenta no indica modalidad y hay crédito y débito | Ofrece los nombres reales. El usuario elige con botón, número o texto y después confirma el resumen. |
| La cuenta no indica modalidad y solo tiene una tarjeta disponible | Usa esa opción. |
| «35 taxi con tarjeta de crédito» en una cuenta de débito | Muestra la diferencia y pide confirmación. Permite cancelar para cambiar de cuenta. |
| Dos tarjetas de la misma modalidad | Pide elegir si el nombre indicado no identifica una sola. |
| El método no está disponible, el catálogo está vacío o el método desaparece antes de confirmar | Detiene el registro. La persona revisa sus métodos y reenvía el gasto. |
| «35 taxi del bolsillo» | Usa el identificador de efectivo. Solo este método descuenta del bolsillo. |
| «mis métodos de pago» o «configurar pago» | Consulta los métodos del usuario. «pago habitual» acepta nombres y posiciones de esa lista. |

Las selecciones pendientes vencen en diez minutos. Una respuesta afirmativa sin elegir entre varias tarjetas no autoriza el registro. El botón de una solicitud anterior no puede confirmar la nueva. Las fotos y los audios siguen pasando por la confirmación habitual.

## Validaciones y límites

La web y el bot ahora consultan `users/{uid}/paymentMethods`. El bot usaba `payment_methods` y daba prioridad a la palabra «tarjeta» incluso si no existía ese identificador. El nuevo flujo compara nombres e identificadores, normaliza acentos y puntuación, descarta opciones inactivas y vuelve a validar el documento al guardar. La API también impide borrar métodos asociados a gastos actuales o de la estructura anterior.

| Prioridad | Pendiente | Riesgo que evita |
| --- | --- | --- |
| Alta | Aplicar la misma comprobación del método y del estado de la cuenta en gastos manuales y programados. Revisar también si hay programaciones activas antes de eliminar un método. | Que una programación use un identificador borrado o una cuenta archivada. |
| Alta | Revisar gastos históricos con el identificador genérico `tarjeta` y solicitar clasificación cuando falte evidencia. | Atribuir compras pasadas a crédito o débito por una suposición. |
| Media | Prevenir métodos con nombres equivalentes tras normalizar espacios y acentos, o añadir un alias visible que los distinga. | Mostrar dos botones indistinguibles si el usuario creó métodos con el mismo nombre. |
| Media | Acordar si crédito requerirá deuda, fechas de corte, pagos y límites disponibles. | Contar dos veces un gasto al pagar después la tarjeta. |
| Media | Revisar aparte los campos cifrados de la tarjeta. El formulario los recoge, pero el servicio de cuentas y la lectura en tiempo real omiten `cardData`. | Que alguien crea que guardó los datos físicos de la tarjeta cuando solo se conservó su modalidad. |

## Comprobaciones locales

La web prueba visibilidad, ayuda accesible, alta y edición. La API y las reglas de Firestore comprueban modalidades compatibles y límites. El emulador reproduce selección y cancelación, un método personalizado, imágenes, audio, botones repetidos, cambio de modalidad y eliminación de métodos entre selección y confirmación. No se reclasificó ningún gasto real.
