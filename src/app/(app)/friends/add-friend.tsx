"use client";

import { UserPlus } from "lucide-react";
import { useState } from "react";
import { requestFriend } from "@/app/actions";
import { useAction } from "@/components/use-action";

export function AddFriend() {
  const { run, pending, error } = useAction();
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  return (
    <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); setSent(false); run(() => requestFriend(code), () => { setCode(""); setSent(true); }); }}>
      <label className="label">Their code
        <input className="field font-mono uppercase" required placeholder="XXXX-XXXX" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} />
      </label>
      <button className="btn-main justify-self-start" disabled={pending}><UserPlus />Send request</button>
      <p role="status" className="text-sm">{sent && "Sent."}</p>
      {error && <p role="alert" className="error">{error}</p>}
    </form>
  );
}
