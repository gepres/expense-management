import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { useAuth } from '@context/AuthContext';
import { MessageCircle, Link2, Unlink, Info, Check, X, Loader2, ChevronDown, ChevronUp, ExternalLink, CheckCircle2, AlertTriangle, Crown, Copy } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import Button from '@components/common/Button';
import Modal, { ModalFooterActions } from '@components/common/Modal';
import { auth, db } from '@services/firebase';

type PendingLink = { phone: string; expiresAt: number; code?: string };

function restorePending(key: string): PendingLink | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? 'null');
    const now = Date.now();
    if (typeof saved?.phone === 'string' && /^\+[1-9]\d{6,14}$/.test(saved.phone) &&
      Number.isSafeInteger(saved.expiresAt) && saved.expiresAt > now && saved.expiresAt <= now + 600_000) {
      return { phone: saved.phone, expiresAt: saved.expiresAt };
    }
  } catch {
    // Si el navegador bloquea el almacenamiento, se puede vincular en la vista actual.
  }
  return null;
}

export default function WhatsAppConfig() {
  const authState = useAuth();
  return <WhatsAppForm key={authState.usuario?.id} {...authState} />;
}

function WhatsAppForm({ usuario, actualizarUsuario, isPro }: ReturnType<typeof useAuth>) {
  const navigate = useNavigate();
  const metaNumber = import.meta.env.VITE_WHATSAPP_BOT_NUMBER?.trim() || '';
  const isLinked = !!usuario?.whatsappPhone;
  const key = usuario?.id && metaNumber ? 'gastos:whatsapp:pending:' + usuario.id : null;
  const [pending, setPending] = useState<PendingLink | null>(() =>
    key && !isLinked && isPro ? restorePending(key) : null);
  const [phoneNumber, setPhoneNumber] = useState(pending?.phone ?? '+51');
  const [loading, setLoading] = useState(false);
  const [showInstructions, setShowInstructions] = useState(false);
  const [showUnlinkConfirm, setShowUnlinkConfirm] = useState(false);
  const [joinCopiado, setJoinCopiado] = useState(false);

  useEffect(() => {
    if (!key) return;
    try {
      // El código de un solo uso nunca se guarda en el navegador.
      if (pending && !isLinked) {
        sessionStorage.setItem(key, JSON.stringify({ phone: pending.phone, expiresAt: pending.expiresAt }));
      } else {
        sessionStorage.removeItem(key);
      }
    } catch {
      // La escucha de Firestore no depende de sessionStorage.
    }
  }, [key, pending, isLinked]);

  useEffect(() => {
    if (!pending || !usuario?.id || isLinked) return;
    const timeout = window.setTimeout(() => {
      setPending(null);
      toast.error('Pasaron los 10 minutos. Genera otro código y envíalo desde el mismo número.');
    }, Math.max(0, pending.expiresAt - Date.now()));
    const unsubscribe = onSnapshot(doc(db, 'users', usuario.id), { includeMetadataChanges: true }, (snapshot) => {
      if (snapshot.metadata.fromCache || snapshot.data()?.whatsappMetaPhone !== pending.phone) return;
      setPending(null);
      toast.success('🎉 ¡Todo listo! Ya puedes enviar tu primer gasto a Gepres Design. Prueba con «25 almuerzo».');
      void actualizarUsuario();
    }, () => toast.error('No pudimos comprobar la vinculación. Recarga la página.'));
    return () => {
      window.clearTimeout(timeout);
      unsubscribe();
    };
  }, [pending, usuario?.id, actualizarUsuario, isLinked]);

  const copiarJoin = async () => {
    try {
      await navigator.clipboard.writeText(joinComando);
      setJoinCopiado(true);
      toast.success('Comando copiado');
      setTimeout(() => setJoinCopiado(false), 1800);
    } catch {
      toast.error('No se pudo copiar');
    }
  };

  const twilioWhatsAppNumber = import.meta.env.VITE_TWILIO_WHATSAPP_NUMBER || '';

  // Palabra clave del Sandbox de Twilio (la que Twilio muestra en
  // Messaging → Try it out → WhatsApp Sandbox). Configurable por env;
  // si no está, se instruye genéricamente.
  const sandboxKeyword = import.meta.env.VITE_TWILIO_SANDBOX_KEYWORD || '';
  const joinComando = sandboxKeyword
    ? `join ${sandboxKeyword}`
    : 'join <código que te muestra Twilio>';

  // Extraer solo el número (remover 'whatsapp:' si existe)
  const whatsappNumber = metaNumber || twilioWhatsAppNumber.replace('whatsapp:', '');
  const digits = whatsappNumber.replace(/\D/g, '');
  const whatsappLink = digits ? `https://wa.me/${digits}` : '';

  const handleLink = async (e: React.FormEvent) => {
    e.preventDefault();

    const phone = phoneNumber.replace(/[ ()-]/g, '');
    if (!/^\+[1-9]\d{6,14}$/.test(phone)) {
      toast.error('Ingresa tu número con el código de país, por ejemplo +51999999999.');
      return;
    }
    if (metaNumber && !/^[1-9]\d{6,14}$/.test(digits)) {
      toast.error('El número del bot aún no está configurado.');
      return;
    }
    if (metaNumber && phone === '+' + digits) {
      toast.error('Ingresa el número personal desde el que escribirás al bot.');
      return;
    }

    setLoading(true);
    try {
      // Obtener el token de Firebase
      const user = auth.currentUser;
      if (!user) {
        throw new Error('Usuario no autenticado');
      }
      const token = await user.getIdToken();

      // Llamar al backend
      const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000/api';
      const response = await fetch(`${API_BASE_URL}/whatsapp/${metaNumber ? 'meta/' : ''}link`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ phoneNumber: phone, provider: metaNumber ? 'meta' : 'twilio' })
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Error al vincular WhatsApp');
      }

      const result = await response.json();
      if (metaNumber || result.pending) {
        const expiresAt = Date.parse(result.expiresAt);
        if (!metaNumber || !result.pending || !/^[0-9a-f]{32}$/.test(result.linkCode) || !Number.isFinite(expiresAt)) {
          throw new Error('Revisa la configuración del bot de WhatsApp.');
        }
        setPhoneNumber(phone);
        setPending({ phone, code: result.linkCode, expiresAt });
        return;
      }
      toast.success('¡WhatsApp vinculado exitosamente!');
      setPhoneNumber('');
      // Actualizar el contexto
      await actualizarUsuario();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Error al vincular WhatsApp');
    } finally {
      setLoading(false);
    }
  };

  const handleUnlink = async () => {
    setLoading(true);
    try {
      // Obtener el token de Firebase
      const user = auth.currentUser;
      if (!user) {
        throw new Error('Usuario no autenticado');
      }
      const token = await user.getIdToken();

      // Llamar al backend
      const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000/api';
      const response = await fetch(`${API_BASE_URL}/whatsapp/${metaNumber ? 'meta/' : ''}unlink`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Error al desvincular WhatsApp');
      }

      const result = metaNumber ? await response.json() : null;
      toast.success(result?.farewellQueued
        ? '¡Hasta pronto! Desconectamos WhatsApp y dejamos una despedida en camino. Tus movimientos siguen guardados.'
        : '👋 ¡Hasta pronto! Tu WhatsApp se desconectó de Gastos. Tus cuentas y movimientos siguen guardados. Puedes volver cuando quieras.', {duration: 6500});
      setPending(null);
      setPhoneNumber('+51');
      setShowUnlinkConfirm(false);
      // Actualizar el contexto
      await actualizarUsuario();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Error al desvincular WhatsApp');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto pb-10">
      <div className="mb-8">
        <h2 className="text-xl font-bold text-foreground mb-2 flex items-center gap-2">
          <img src="/gepres-asistente.png" alt="" width={44} height={44} className="rounded-full" />
          Gepres Design en WhatsApp
        </h2>
        <p className="text-muted-foreground">
          Conecta tu número personal al asistente de Gepres Design para gestionar Gastos por WhatsApp.
        </p>
      </div>

      {/* Estado de Vinculación */}
      <div className={`p-6 rounded-xl border-2 mb-6 ${
        isLinked 
          ? 'bg-success/5 border-success/20' 
          : 'bg-muted/50 border-border'
      }`}>
        <div className="flex items-start gap-4">
          <div className={`p-3 rounded-full ${
            isLinked ? 'bg-success/10 text-success' : 'bg-muted text-muted-foreground'
          }`}>
            {isLinked ? <Check className="h-6 w-6" /> : <X className="h-6 w-6" />}
          </div>
          <div className="flex-1">
            <h3 className="font-semibold text-foreground mb-1 flex items-center gap-2">
              {isLinked ? (
                <>
                  <CheckCircle2 className="h-5 w-5 text-success" />
                  WhatsApp Vinculado
                </>
              ) : (
                <>
                  <AlertTriangle className="h-5 w-5 text-yellow-500" />
                  {pending ? 'Confirmación pendiente' : 'WhatsApp sin vincular'}
                </>
              )}
            </h3>
            {isLinked ? (
              <>
                <p className="text-sm text-muted-foreground mb-2">
                  Número: <span className="font-mono">{usuario?.whatsappPhone}</span>
                </p>
                <p className="text-xs text-muted-foreground mb-3">
                  Vinculado el: {usuario?.whatsappLinkedAt ? new Date(usuario.whatsappLinkedAt).toLocaleDateString() : 'N/A'}
                </p>
                {whatsappLink && (
                  <a
                    href={metaNumber ? whatsappLink + '?text=ayuda' : whatsappLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-4 py-2 bg-success hover:bg-success/90 text-white rounded-lg font-medium text-sm transition-all active:scale-95"
                  >
                    <MessageCircle className="h-4 w-4" />
                    Abrir WhatsApp
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                {pending
                  ? 'Esperamos la confirmación de WhatsApp. El código dura 10 minutos y solo se usa una vez.'
                  : 'Usa el número desde el que escribirás al asistente. Incluye el código de país.'}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Formulario de Vinculación - iOS Style */}
      {!isLinked && (
        <div className="bg-card rounded-2xl border border-border shadow-sm mb-6 relative overflow-hidden">
          {!isPro && (
            <div className="absolute inset-0 bg-background/60 backdrop-blur-[2px] z-10 flex flex-col items-center justify-center p-6 text-center">
              <div className="p-3 bg-amber-500/10 rounded-full mb-3">
                <Crown className="h-8 w-8 text-amber-500" />
              </div>
              <h3 className="font-bold text-lg mb-2">Función PRO</h3>
              <p className="text-sm text-muted-foreground mb-4 max-w-xs">
                Vincula tu WhatsApp para registrar gastos al instante enviando un mensaje.
              </p>
              <Button
                onClick={() => navigate('/configuracion?tab=perfil')}
                variant="pro"
                icon={Crown}
                className="px-6 py-2.5"
              >
                Actualizar a PRO
              </Button>
            </div>
          )}
          
          <div className="p-4 border-b border-border/50">
            <h3 className="font-semibold text-foreground flex items-center gap-2">
              <Link2 className="h-5 w-5" />
              Vincular WhatsApp
            </h3>
          </div>
          <form onSubmit={handleLink} className="p-4 space-y-4">
            <div>
              <label htmlFor="whatsapp-phone" className="text-xs font-medium text-muted-foreground mb-1.5 block">
                Tu número de WhatsApp
              </label>
              <input
                id="whatsapp-phone"
                type="tel"
                value={phoneNumber}
                onChange={(e) => {
                  setPending(null);
                  setPhoneNumber(e.target.value);
                }}
                placeholder="+51999999999"
                className="w-full bg-transparent border-0 focus:outline-none focus:ring-0 text-base font-mono border-b border-border/50 pb-2"
                disabled={!isPro || loading}
              />
              <p className="text-xs text-muted-foreground mt-1">
                {metaNumber
                  ? 'Usa tu número personal con código de país, por ejemplo +51 para Perú.'
                  : 'Incluye el código de país, por ejemplo +51 para Perú.'}
              </p>
            </div>
            {pending && !pending.code && (
              <p className="text-sm text-muted-foreground" role="status">
                Si ya enviaste el mensaje desde {pending.phone}, espera la confirmación aquí.
                Si todavía no lo enviaste, genera otro código. El nuevo reemplazará al anterior.
              </p>
            )}
            {pending?.code && (
              <div className="space-y-3" role="status">
                <p className="text-sm text-muted-foreground">
                  Envía el mensaje preparado a Gepres Design desde {pending.phone}. No compartas el código.
                  Esta página se actualizará cuando el bot confirme el vínculo.
                </p>
                <a
                  href={whatsappLink + '?text=' + encodeURIComponent('¡Hola, Gepres Design! Quiero conectar mi WhatsApp a Gastos para registrar mis movimientos.\n\nCódigo de vinculación: ' + pending.code)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-center gap-2 rounded-lg bg-success px-4 py-3 font-medium text-white"
                >
                  <MessageCircle className="h-4 w-4" />
                  Enviar código por WhatsApp
                </a>
              </div>
            )}
            <button
              type="submit"
              disabled={loading || !isPro}
              className="w-full bg-primary hover:bg-primary/90 text-primary-foreground py-2.5 rounded-lg font-medium flex items-center justify-center gap-2 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Vinculando...
                </>
              ) : (
                <>
                  <Link2 className="h-4 w-4" />
                  {pending ? 'Generar otro código' : 'Vincular WhatsApp'}
                </>
              )}
            </button>
          </form>
        </div>
      )}

      {/* Botón de Desvincular */}
      {isLinked && (
        <div className="mb-6">
          <button
            onClick={() => setShowUnlinkConfirm(true)}
            className="w-full bg-destructive/10 hover:bg-destructive/20 text-destructive py-2.5 rounded-lg font-medium flex items-center justify-center gap-2 transition-all border border-destructive/20"
          >
            <Unlink className="h-4 w-4" />
            Desvincular WhatsApp
          </button>
        </div>
      )}

      {/* Modal de Confirmación de Desvinculación */}
      <Modal
        isOpen={showUnlinkConfirm}
        onClose={() => setShowUnlinkConfirm(false)}
        title="¿Desconectar WhatsApp de Gastos?"
        size="sm"
        footer={
          <ModalFooterActions
            onCancel={() => setShowUnlinkConfirm(false)}
            onConfirm={handleUnlink}
            confirmText={loading ? 'Desconectando…' : 'Desconectar de Gastos'}
            confirmVariant="destructive"
            disabled={loading}
          />
        }
      >
        <div className="space-y-4">
          <div className="flex items-center justify-center">
            <div className="p-4 bg-destructive/10 rounded-full">
              <AlertTriangle className="h-12 w-12 text-destructive" />
            </div>
          </div>
          <div className="text-center">
            <p className="text-sm text-muted-foreground">
              El número <strong>{usuario?.whatsappPhone}</strong> dejará de registrar y consultar datos en Gastos por este canal.
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              Conservas tus gastos, cuentas, saldos y plan. El chat seguirá en tu teléfono.
              Para volver a usarlo, vincula tu número otra vez.
            </p>
          </div>
        </div>
      </Modal>

      {/* Instrucciones de Uso */}
      <div className="p-6 rounded-xl bg-muted/50 border border-border">
        <button
          aria-expanded={showInstructions}
          onClick={() => setShowInstructions(!showInstructions)}
          className="w-full flex items-center justify-between text-left"
        >
          <h3 className="font-semibold text-foreground flex items-center gap-2">
            <Info className="h-5 w-5" />
            Cómo usar el bot
          </h3>
          {showInstructions ? (
            <ChevronUp className="h-5 w-5 text-muted-foreground" />
          ) : (
            <ChevronDown className="h-5 w-5 text-muted-foreground" />
          )}
        </button>

        {showInstructions && (
          <div className="mt-4 space-y-4 text-sm">
            {metaNumber ? (
              <p className="text-muted-foreground">
                El número de Gepres Design es <strong>{metaNumber}</strong>. Envía el mensaje preparado desde tu WhatsApp personal y escribe <strong>ayuda</strong>. No compartas el código.
                Puedes añadir un comentario a la foto de tu comprobante o dictar un gasto. Revisa el importe, la cuenta y la fecha antes de confirmar.
              </p>
            ) : (
            <div className="rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 p-3">
              <h4 className="font-medium text-amber-800 dark:text-amber-200 mb-1">
                📲 Paso 1: Conéctate al bot (solo la primera vez)
              </h4>
              <p className="text-xs text-amber-800/90 dark:text-amber-200/90 mb-2">
                Desde tu WhatsApp, envía este mensaje al número{' '}
                <span className="font-mono">
                  {whatsappNumber || '(número de Twilio)'}
                </span>
                :
              </p>
              <div className="bg-background rounded-lg flex items-center gap-2 pl-3 pr-1 py-1">
                <code className="font-mono text-xs flex-1 break-all">
                  {joinComando}
                </code>
                <button
                  type="button"
                  onClick={copiarJoin}
                  className="p-2 rounded-md hover:bg-accent text-muted-foreground transition-colors flex-shrink-0"
                  title="Copiar comando"
                  aria-label="Copiar comando"
                >
                  {joinCopiado ? (
                    <Check className="h-4 w-4 text-emerald-600" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>
            )}

            <div>
              <h4 className="font-medium text-foreground mb-2">📝 Registrar un gasto</h4>
              <div className="bg-background p-3 rounded-lg font-mono text-xs space-y-1">
                <div>"50 almuerzo"</div>
                <div>"25.50 taxi"</div>
                <div>"Gasté en comida 35.90 el 03-11-26 a las 8:14pm"</div>
                <div>"12 pan del bolsillo"</div>
              </div>
            </div>

            <div>
              <h4 className="font-medium text-foreground mb-2">📊 Ver resumen del día</h4>
              <div className="bg-background p-3 rounded-lg font-mono text-xs">
                "resumen hoy"
              </div>
            </div>

            <div>
              <h4 className="font-medium text-foreground mb-2">Banco y bolsillo</h4>
              <div className="bg-background p-3 rounded-lg font-mono text-xs space-y-1">
                <div>saldo</div>
                <div>pago habitual efectivo</div>
                <div>retirar 50</div>
                <div>depositar 20</div>
                <div>abonar 100 al bolsillo</div>
              </div>
              <p className="mt-2 text-muted-foreground">
                Un retiro pasa saldo del banco al bolsillo. Un depósito hace el recorrido inverso.
                Un abono suma un ingreso nuevo. Solo cambia el registro en Gastos.
              </p>
            </div>

            <div>
              <h4 className="font-medium text-foreground mb-2">❓ Ver ayuda</h4>
              <div className="bg-background p-3 rounded-lg font-mono text-xs">
                "ayuda"
              </div>
            </div>

            <div className="pt-2 border-t border-border">
              <p className="text-xs text-muted-foreground">
                ¿Tienes una idea? Escribe <strong>mejora</strong> seguida de tu sugerencia. El asistente te pedirá confirmación antes de compartirla con el equipo. Evita incluir datos privados.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
