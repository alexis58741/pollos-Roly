# Base de datos de Pollos Roly

## Instalar en Supabase

1. Crea un proyecto NUEVO para **Pollos Roly**. No uses el de Pollos Qué Delicia.
2. En **SQL Editor → New query**, copia **todo** `01_pollos_roly.sql` y pulsa **Run**. Se ejecuta en una transacción. Puede repetirse sobre el mismo esquema v1 sin borrar datos; no es un actualizador de esquemas antiguos.
3. En **Authentication → Users → Add user**, crea tu usuario con correo y contraseña. Confirma el correo con la opción de la interfaz si quieres entrar sin esperar el mensaje de confirmación.
4. Abre `02_primer_administrador.sql`. La declaración `v_correo text := ...` contiene el correo configurado. Para otra cuenta, cambia solo esa declaración; conserva la comparación que detecta el marcador. Ejecuta el archivo completo en SQL Editor.
5. Ejecuta completo `03_productos_pollos.sql` para los campos del producto, ofertas y fotografías.
6. Ejecuta completo `04_compras_multiples.sql` para registrar varios insumos por compra. En una base existente ejecuta las actualizaciones pendientes y pulsa Actualizar datos; no repitas 01.

El primer archivo crea tablas, restricciones, índices, funciones, vistas y RLS. Solo carga categorías iniciales y configuración; no crea ventas, precios, stock o empleados ficticios. El segundo activa tu perfil como Administrador. No crea ni almacena contraseñas.

El script se detiene si detecta perfiles de otro sistema sin la marca del esquema de Roly. No importa automáticamente los ejemplos o cambios del navegador.

## Conexión de la aplicación

La aplicación ahora usa Supabase para iniciar sesión y guardar los datos. La URL y la clave pública **publishable** (o `anon`) se configuran en `.env.local`, siguiendo `.env.example`. Reinicia el servidor cuando cambies esos valores. Ejecutar SQL en otro proyecto no cambia automáticamente la configuración de la aplicación.

No hace falta compartir tu contraseña de Supabase ni pegar una clave `secret` o `service_role` en el chat. Las operaciones usan la sesión del administrador y RLS. Crea cuentas nuevas en Authentication → Users y pulsa Actualizar usuarios en el sistema para asignarles sus permisos. La invitación automática no forma parte de esta conexión con clave pública.

## Apartados y tablas

| Apartado | Tablas / vistas |
|---|---|
| Dashboard, Ventas y Reportes | `pedidos`, `detalle_pedido`, `pagos_pedido`, `resumen_ventas`, `resumen_pagos`, `resumen_productos` |
| Caja | `turnos_caja`, `movimientos_caja` |
| Avisos | `comunicados` |
| Menú | `categorias`, `productos` |
| Snacks | `stock_snacks` |
| Insumos | `insumos`, `alertas_stock` |
| Proveedores / Compras | `proveedores`, `compras` |
| Usuarios del Sistema / Mi Perfil | `perfiles`, relacionados con `auth.users` |
| Empleados | `personal_operativo` (personal operativo sin credenciales) |
| Asistencia | `asistencias`, relacionada con `perfiles` o `personal_operativo` |
| Usuarios del Sistema / Pagos al Personal | `perfiles`, `personal_operativo`, `pagos_personal` |
| Ingreso / Egreso | `movimientos_financieros` |
| Sucursales / Configuración | `sucursales`, `configuracion` |

Las columnas usan español y UUID. `lib/supabase/mapping.ts` traduce los datos a la interfaz y `app/admin/actions.ts` valida y guarda los cambios. Los datos demo no se importan. El mes de un pago se guarda como primer día del mes: `2026-10` en pantalla corresponde a `2026-10-01` en SQL. `correo_contacto` del perfil no cambia el correo de acceso de Auth.

## Funciones del servidor

La aplicación usa `supabase.rpc(...)` para estas operaciones:

| Función | Comportamiento |
|---|---|
| `registrar_compra` | Compra de un insumo y aumento de stock atómicos. |
| `anular_compra` | Revierte una sola vez si hay existencias suficientes. |
| `abrir_turno` | Abre caja para el usuario autenticado; cada cajero puede tener un turno abierto por sucursal. |
| `registrar_movimiento_caja` | Ingreso/retiro de un turno abierto sin sobregirar efectivo. |
| `cerrar_turno` | Guarda esperado, contado, diferencia y cierre. |
| `registrar_pedido` | Preparación para POS: precios del servidor, pagos mixtos y descuento de snacks. |
| `cambiar_estado_pedido` | Cancela devolviendo snacks una vez; protege cajas cerradas. |
| `actualizar_mi_perfil` | Edita datos de contacto sin elegir rol ni activarse. |

Compras, caja y pedidos no admiten escrituras directas desde el cliente. Los pagos realizados al personal son inmutables; finanzas admite solo alta y consulta. El inventario permite eliminar insumos únicamente cuando no están vinculados a compras; el historial de compras impide borrar los demás. Las correcciones de movimientos ya contabilizados requieren registrar su contrapartida.

Los usuarios nuevos reciben un perfil **inactivo** con rol Cajero. Los roles enviados en metadata no otorgan privilegios. Solo Administrador activo gestiona el negocio en esta etapa; Supervisor y Cajero quedan sin acceso operativo hasta implementar sus módulos.

Las compras y la nómina no crean retiros de caja automáticamente. El balance de Reportes suma ventas y otros ingresos, y resta compras, pagos realizados y otros egresos. No calcula utilidad contable ni costo de insumos consumidos.

## Verificación

`npm run test:db` ejecuta el SQL en PostgreSQL embebido (PGlite), con Auth simulado: instalación repetible, RLS, roles, transacciones, anulaciones, pagos mixtos, stock y caja. La conexión real también se comprobó: acceso del administrador, lectura y guardado de configuración con recarga y restauración del valor original, además de bloqueo sin sesión.

Instalar el motor de pruebas, si hace falta: `npm install --prefix tests/sql-runtime`. No forma parte de la aplicación publicada.

Referencias oficiales: [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security), [perfiles y Auth](https://supabase.com/docs/guides/auth/managing-user-data), [funciones SQL](https://supabase.com/docs/guides/database/functions).


## Actualización del formulario de Pollos

En una base ya instalada, ejecutar **03_productos_pollos.sql completo** en Supabase → SQL Editor → New query → Run. Después pulsar Actualizar datos en el sistema. Para una instalación nueva, ejecutar 01, 02 y 03 en ese orden. No hace falta volver a crear usuarios ni volver a ejecutar 01 sobre la base actual.

03 agrega descripción, precio de oferta, fotografía, orden, selección de acompañamientos y tipo de presas. Los valores de presas son leg_thigh (Pierna y Contra), breast_wing (Pecho y Ala) y all (Todas). Son independientes del precio. La oferta debe ser positiva y menor al precio regular. El RPC registrar_pedido aplica el precio de oferta sin modificar ventas antiguas.

Las fotografías JPG/PNG/WebP de hasta 5 MB se guardan en el bucket público productos; son imágenes del menú. Solo un administrador activo puede subir, listar o eliminar archivos. La aplicación valida la firma del archivo y reemplaza fotografías con rutas únicas. Un fallo de guardado puede dejar un archivo sin usar; se conserva para evitar borrar una fotografía cuyo guardado no se pudo confirmar.

La clave anon usada por la aplicación no puede crear columnas ni políticas. Este cambio requiere ejecutar el SQL con el SQL Editor del propietario del proyecto. Nunca coloques una clave service_role en el navegador ni en variables NEXT_PUBLIC.

Referencias de Storage: [acceso con RLS](https://supabase.com/docs/guides/storage/security/access-control) y [buckets y límites de subida](https://supabase.com/docs/guides/storage/buckets/creating-buckets).


## Actualización de Registrar compra

Ejecuta **04_compras_multiples.sql completo** en Supabase → SQL Editor → New query → Run. Es independiente de 03; requiere la base 01 y el administrador 02. No borra ni reagrupa compras anteriores.

El formulario selecciona una sucursal activa, un proveedor opcional, comprobante y fecha. Agrega insumos existentes o nuevos con unidad, cantidad y precio unitario; revisa subtotales y total, quita líneas y confirma la lista. Si escribiste otro insumo pendiente, debes añadirlo o borrar su nombre antes de confirmar. Para cambiar de sucursal, quita primero las líneas de la lista.

El RPC registrar_compra_multiple valida el administrador, la sucursal, el proveedor y todos los insumos. Crea los nuevos y actualiza existencias en una transacción. Un documento repetido se rechaza para evitar duplicar compras al reintentar. El historial muestra una fila por compra; Reportes suma las líneas una sola vez, con redondeo a dos decimales por línea.

Anular cualquier línea del documento revierte todas juntas. Si falta stock de un insumo, no anula nada. Las compras antiguas siguen anulándose individualmente. Los insumos nuevos quedan en inventario con mínimo 0 para que puedas ajustarlo después. La compra no genera un retiro de caja automático.

Pruebas: npm test incluye validación, subtotales y agrupación del historial. npm run test:db ejecuta 04 dos veces y verifica proveedor opcional, insumos nuevos, reintentos, fallo parcial sin cambios, anulación conjunta y acceso exclusivo de administradores.


## Roles y registro biométrico de asistencia

Ejecuta `05_roles_usuarios.sql` para que la base admita los puestos operativos; ejecutarlo no implica que esos puestos tengan que recibir cuentas de acceso. Ejecuta `06_asistencia.sql` para crear asistencia, `07_asistencia_biometrica.sql` para permitir plantillas faciales sin fotos por marcación y `08_salida_asistencia.sql` para guardar la hora de salida al cerrar sesión de cuentas antiguas. Con el kiosco actual, el personal operativo se registra en **Empleados** y marca en `/asistencia` sin iniciar sesión. El Cajero conserva su cuenta y su plantilla facial, marca en la misma tablet y luego entra al punto de venta. Las plantillas guardan un descriptor numérico, no una foto de cada marcación. Administrador conserva acceso al panel.

Para que las cuentas de usuario aparezcan en el selector de Pagos al Personal, ejecuta `09_usuarios_personal_nomina.sql`. Vincula las cuentas existentes y sincroniza nuevas cuentas con sucursal asignada al directorio interno de nómina. Las cuentas y sus sucursales se administran desde Usuarios del Sistema. Ejecuta también `10_pago_personal_formulario.sql` para registrar pagos vinculados a una cuenta o con un nombre manual, elegir tipo de pago, estado, descripción y observaciones.

En **Usuarios del Sistema** solo se crean cuentas de acceso para Administrador y Cajero. Registra Cocinero, Mesero, Repartidor, Limpieza y Supervisor en **Empleados**; esos registros no necesitan correo ni contraseña. Para que la tablet pueda reconocerlos, usa **Registrar rostro** en su fila y confirma que la persona autoriza guardar su plantilla biométrica numérica. No se guardan fotografías de las marcaciones.

## Punto de venta del cajero

Ejecuta `11_cajero.sql` en Supabase después de las migraciones anteriores. El archivo repara las tablas POS faltantes sin borrar productos ni movimientos; requiere que existan `perfiles` y `sucursales` con las columnas de Pollos Roly. El Cajero activo debe tener sucursal asignada en Usuarios del Sistema. Después de marcar asistencia facial entra a `/cajero`; si no hay turno abierto, verá el formulario para poner el monto de apertura. Luego puede registrar ventas de productos activos, elegir Efectivo/QR/Tarjeta, registrar ingresos o egresos y cerrar la caja con arqueo. El punto de venta limita el acceso a datos de su sucursal y las operaciones validan precios, promociones, stock de snacks y turno en la base de datos.

Para pedir platos de pollo con selección por porción, ejecuta `14_personalizacion_pollo.sql` después de 11, 12 y 13, luego `39_preparaciones_brasa_broaster.sql` y `41_dos_presas_por_cuarto.sql`. El cajero muestra Brasa y Broaster arriba, y debajo limita las presas al tipo asignado al producto y precio: Pierna y Contra, Pechuga y Ala, o Mixto con las cuatro. Cada cuarto guarda dos presas, preparación y acompañamientos. Las elecciones aparecen en la comanda y el comprobante, y se descuentan del stock por caja.

Para administrar bebidas por sucursal, ejecuta `15_inventario_bebidas.sql` después de 11, 12, 13 y 14. Aparecerá el apartado **Bebidas** en el administrador. Cada producto de la categoría Bebidas se muestra por sucursal, permite registrar unidades en freezer y almacén, y el POS muestra el total disponible. Las ventas descuentan primero del freezer y después del almacén; editar pedidos revierte el consumo anterior y las anulaciones restituyen las cantidades en su ubicación original.

Para avisar cuando el **freezer** llegue al mínimo y trasladar unidades desde almacén sin perder stock, ejecuta `22_reposicion_bebidas.sql` después de `15_inventario_bebidas.sql`. Administrador y cajero verán las alertas en su pantalla. Pueden activar avisos del navegador en su dispositivo mientras la aplicación esté abierta; para recibir avisos con la aplicación cerrada se necesitaría configurar un servicio de notificaciones push adicional.

Para que cada nueva venta aparezca ya como completada en el historial del cajero, ejecuta `16_pedidos_completados.sql` en Supabase. La base conserva el estado interno `Entregado`, que el punto de venta presenta como **Completado**.

Para que el Cajero pueda ver los avisos publicados para su sucursal y recibirlos automáticamente en pantalla, ejecuta `23_avisos_cajero.sql` en Supabase después de `11_cajero.sql`. Los avisos se revisan periódicamente mientras la pantalla del cajero está abierta; cada aviso nuevo aparece durante cinco segundos y también queda disponible desde la campana.

Para habilitar el botón **Eliminar** del apartado Insumos, ejecuta `17_eliminar_insumo.sql` en Supabase. Solo un administrador puede eliminar un insumo sin compras relacionadas; los insumos usados en compras permanecen para proteger el historial.

En **Sucursales**, el formulario permite crear y editar, el botón de encendido activa o desactiva, y **Eliminar** borra solo sucursales sin registros relacionados. Ejecuta `35_eliminar_sucursal.sql` en Supabase; si una sucursal ya tiene actividad, desactívala para conservar su historial.

En **Menú → Platos y productos**, puedes crear, editar, pausar/reactivar y eliminar productos sin ventas ni inventario asociado. En **Menú → Categorías**, puedes crear, editar, archivar/reactivar y eliminar categorías sin productos vinculados. Ejecuta `36_eliminar_catalogo.sql` en Supabase para habilitar la eliminación segura.

Para habilitar **Eliminar cuenta** en Usuarios del Sistema, ejecuta `18_eliminar_usuario.sql` en Supabase. No permite eliminar la sesión propia ni cuentas vinculadas a asistencias, ventas, turnos, compras o pagos; en esos casos desactiva la cuenta para preservar el historial.

Para configurar una hora de entrada y una tolerancia generales para todos los empleados, ejecuta `20_tiempo_asistencia_general.sql` en Supabase. El apartado **Tiempo asistencia** guarda un único horario global para el personal activo, incluidos cajeros y cocineros.

Si el Administrador ve un error de permisos al guardar esa configuración, ejecuta `31_guardar_tiempo_asistencia.sql`. El guardado valida el rol de Administrador en la base de datos y funciona aunque el permiso de actualización directa de `configuracion` haya sido revocado.

Para activar el registro de tardanzas y multas, ejecuta `21_multas_asistencia.sql` después de las migraciones 20 y 06. La hora y tolerancia se configuran desde **Tiempo asistencia**.

Para que el kiosco de `/asistencia` también identifique personal sin cuenta y conserve la marcación facial del Cajero, ejecuta `25_personal_sin_cuenta.sql` después de `21_multas_asistencia.sql` y `24_asistencia_kiosco.sql`. La migración conserva las asistencias y plantillas existentes, y permite asociar nuevos registros a `personal_operativo`. El Administrador registra los rostros desde **Empleados**; los Cajeros conservan la plantilla de su cuenta y marcan en la misma tablet. Después de ejecutar el script, actualiza la página.

Para que la tablet muestre el nombre reconocido y pida confirmación antes de guardar la asistencia, ejecuta `37_confirmacion_asistencia.sql` después de la migración 25. Si el rostro se identifica con un nombre incorrecto, al pulsar **No soy yo** no se guarda la marcación ni su multa.

Si el Cajero inicia sesión antes de marcar, ejecuta `38_asistencia_cajero_cuenta_propia.sql` después de la 37. La tablet compara entonces solo contra el rostro de esa cuenta y no puede registrar accidentalmente la asistencia de otro empleado. Si no reconoce al Cajero, puede renovar su propia plantilla desde el enlace que aparece en pantalla.

La migración `27_sueldo_y_multa_proporcional.sql` guardaba el sueldo mensual y fue reemplazada por el cálculo diario diferenciado de la migración 28. Si ya ejecutaste la 27, conserva sus datos; luego ejecuta también la 28.

Para registrar cuánto gana cada persona por día entre semana y por día de fin de semana, ejecuta `28_pago_diario_multas.sql` después de `25_personal_sin_cuenta.sql`. En **Empleados** o al crear/editar una cuenta de Cajero ingresa ambas tarifas diarias en Bs. La tarifa por minuto se calcula como pago diario ÷ 8 ÷ 60 y se multiplica por los minutos tarde después de la tolerancia; se redondea a centavos.

Si ya ejecutaste la migración 28, ejecuta también `30_multa_segun_pago_diario.sql`. Esta elimina el monto fijo global: las nuevas tardanzas se calculan solo con el pago diario del empleado. Si no tiene una tarifa configurada para ese día, no se crea una multa.

Para descontar las tardanzas pendientes al pagar a un empleado, ejecuta `29_descuentos_multa_pagos_personal.sql` después de `28_pago_diario_multas.sql`. Al seleccionar al empleado en **Pagos al Personal**, se muestran las multas pendientes hasta la fecha del pago y el monto neto. Al registrar, Supabase vuelve a calcular el descuento de forma atómica, lo resta del monto bruto y conserva el detalle por multa; si el pago no alcanza a cubrirlas todas, el saldo sigue pendiente para otro pago. Los pagos anteriores se conservan y quedan con descuento cero.

Para que el cajero registre pollos enteros separados por preparación y descuente las presas elegidas en pedidos, ejecuta `26_stock_presas.sql` después de `14_personalizacion_pollo.sql`. También actualiza una tabla `stock_presas` antigua: conserva sus cantidades sin clasificación y las asigna una sola vez al stock que en pantalla se llama Brasa. Cada pollo nuevo suma dos unidades de cada presa al stock Brasa o Broaster.

Para que las presas se controlen por caja y cada turno nuevo empiece en cero, ejecuta `32_stock_presas_por_turno.sql` después de la migración 26. Las ventas descuentan del stock del turno abierto; el saldo de turnos ya cerrados se conserva separado y no pasa a la siguiente caja. Si había varias cajas abiertas al migrar, el saldo anterior de la sucursal se asigna a una sola (la más antigua) para evitar duplicarlo.

Para habilitar Brasa en el cajero, ejecuta `39_preparaciones_brasa_broaster.sql` en Supabase. Brasa usa el stock guardado en las columnas históricas Espiedo; en pantalla aparece como Brasa. Broaster conserva su stock separado.

Ejecuta `42_preparacion_por_presa.sql` para combinar presas Brasa y Broaster en un cuarto. El inventario descuenta cada presa de su preparación y la comanda detalla ambas. El script también admite el formato de los pedidos anteriores.

Después, ejecuta `43_presas_por_tipo_de_cuarto.sql` para validar las presas según el nombre del cuarto. Pierna/Contra ofrece esas dos presas, Pechera ofrece pechuga, Pecho/Ala ofrece ambas y Mixto ofrece las cuatro.

`44_presas_pollo_entero_y_medio.sql` permite seleccionar de una a cuatro presas distintas en ambos platos, con Brasa o Broaster por presa. Aplica esta migración después de la 43.

Aplica después `45_ocho_presas_pollo_entero.sql`. El cajero pide dos alas, dos pechugas, dos piernas y dos contras por pollo entero. Cada unidad se descuenta del inventario de su preparación. Los pedidos anteriores siguen disponibles.

Ejecuta `46_tipos_de_pedido.sql` para guardar el tipo de servicio en cada pedido. Mesa y Para llevar requieren un pago por el total. Consumo interno registra el pedido con Bs 0, sin pagos ni movimientos de dinero, y descuenta los productos del inventario.

Para ingresar medios pollos al stock, ejecuta `33_medios_pollos.sql` después de la migración 32. Acepta cantidades en pasos de 0,5: cada pollo suma 2 de cada presa y cada medio pollo suma 1 de cada presa en la preparación elegida.

Si una marcación posterior a la hora más tolerancia aparece como **A tiempo** o sin multa, ejecuta `34_reparar_multas_asistencia.sql` después de las migraciones 29 y 30. Reinstala el disparador de asistencia, repara multas pendientes en cero y crea multas faltantes para tardanzas históricas cuando el empleado ya tenga un pago diario configurado. El administrador calcula también los minutos y el monto en pantalla a partir de la hora, tolerancia y tarifa diaria.
