import { useState } from "react";
import { useLive } from "../api/live";
import { t } from "../i18n";

export function CopyButton({ value, label }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const { announce } = useLive();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const area = document.createElement("textarea");
      area.value = value;
      document.body.append(area);
      area.select();
      document.execCommand("copy");
      area.remove();
    }
    setCopied(true);
    announce(t("common.copied"));
    setTimeout(() => setCopied(false), 2000);
  };
  return <button type="button" className="btn small" onClick={() => void copy()}>{copied ? t("common.copied") : label ?? t("common.copy")}</button>;
}
