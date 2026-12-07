/** El plan de CanchaYa. La cuota de instalación se cobra aparte, fuera de la aplicación. */
export const BILLING = {
  /** Mensualidad en pesos. */
  monthlyPrice: 79_900,
  /** Días gratis desde el registro. La base de datos usa el mismo valor por defecto (migración *_suscripciones). */
  trialDays: 30,
  /** Días después del vencimiento en que todo sigue funcionando, con un aviso. Después se pausa la página pública. */
  graceDays: 5,
  /** Desde cuántos días antes de vencer la prueba se le avisa al dueño. */
  warnDaysBefore: 7,
};
