import React, { useCallback, useRef, useState, type ReactElement } from "react";
import { Modal, View } from "react-native";
import { FormFlowForm, type FormFlowFormProps, type FormFlowHandle } from "./FormFlowForm";

/**
 * Modal presentation. Render `modal` once in your tree and call `present()`:
 *   const { present, modal } = useFormFlow({ baseUrl, slug: "onboarding", uid });
 * The modal closes itself on submit and `close` (after your callbacks run).
 */
export function useFormFlow(props: Omit<FormFlowFormProps, "style">): { present: (override?: Partial<FormFlowFormProps>) => void; dismiss: () => void; isOpen: boolean; modal: ReactElement } {
  const [state, setState] = useState<Partial<FormFlowFormProps> | null>(null);
  const form = useRef<FormFlowHandle>(null);
  const dismiss = useCallback(() => setState(null), []);
  const present = useCallback((o: Partial<FormFlowFormProps> = {}) => setState(o), []);
  const merged = { ...props, ...(state ?? {}) } as FormFlowFormProps;
  // Android back: the form's exit prompt first; its close then reaches onClose below
  const modal = (
    <Modal visible={state !== null} animationType="slide" presentationStyle="fullScreen" onRequestClose={() => { if (form.current) form.current.requestExit(); else { merged.onClose?.(); dismiss(); } }}>
      <View style={{ flex: 1 }}>
        {state !== null && (
          <FormFlowForm
            ref={form}
            showClose
            adopt={false} // a Modal is its own window: a form drawn by the root host would sit behind it
            {...merged}
            onSubmit={(e) => { (merged.onSubmit ?? merged.onComplete)?.(e); dismiss(); }}
            onClose={() => { merged.onClose?.(); dismiss(); }}
          />
        )}
      </View>
    </Modal>
  );
  return { present, dismiss, isOpen: state !== null, modal };
}
