/**
 * Admin registration actions shared by the Registrations page and the tournament page:
 * approve, reject (with reason), edit seed / payment.
 */
import { api } from './api.js';
import { formModal, options, toast, runAction, confirmDialog, esc } from './ui.js';

export async function approveRegistration(button, reg, onDone) {
  const name = reg.player?.name || reg.team?.name || 'this participant';
  const ok = await confirmDialog({
    title: 'Approve registration?',
    message: `Approve <strong>${esc(name)}</strong>? Capacity is re-checked inside a transaction and the participant is notified.`,
    confirmText: 'Approve',
  });
  if (ok && await runAction(button, () => api.patch(`/registrations/${reg._id}/approve`), 'Registration approved')) onDone?.();
}

export function rejectRegistration(reg, onDone) {
  formModal({
    title: `Reject ${reg.player?.name || reg.team?.name || 'registration'}`,
    size: 'sm',
    submitText: 'Reject',
    fields: `<div class="field"><label for="remarks" class="required">Reason (sent to the participant)</label><textarea class="textarea" id="remarks" name="remarks" required maxlength="300"></textarea></div>`,
    async onSubmit(values) {
      await api.patch(`/registrations/${reg._id}/reject`, values);
      toast('Registration rejected');
      onDone?.();
    },
  });
}

export function editRegistration(reg, onDone) {
  formModal({
    title: 'Seed & payment',
    size: 'sm',
    fields: `
      <div class="stack">
        <div class="field"><label for="seed">Seed</label><input class="input" type="number" id="seed" name="seed" min="1" value="${reg.seed ?? ''}"><span class="hint">1 = top seed. Used to build the knockout bracket.</span></div>
        <div class="field"><label for="payment">Payment</label><select class="select" id="payment" name="paymentStatus">${options(['unpaid', 'paid', 'waived'], reg.paymentStatus)}</select></div>
      </div>`,
    async onSubmit(values) {
      await api.patch(`/registrations/${reg._id}`, values);
      toast('Registration updated');
      onDone?.();
    },
  });
}
