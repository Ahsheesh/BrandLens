// "Type your business name": the quickest way into setup. The name arrives there already filled in.
import { ArrowRight } from "lucide-react";
import { useId, useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router-dom";

export function NameForm({ label, placeholder, cta, className = "", onName }: { label: string; placeholder: string; cta: string; className?: string; onName?: (name: string) => void }) {
  const id = useId();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    navigate(name.trim() ? `/setup?name=${encodeURIComponent(name.trim())}` : "/setup");
  };
  return (
    <form className={`name-form ${className}`} onSubmit={submit}>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <input
        id={id}
        value={name}
        onChange={(e) => {
          setName(e.target.value);
          onName?.(e.target.value);
        }}
        placeholder={placeholder}
        autoComplete="organization"
        maxLength={80}
      />
      <button type="submit" className="btn btn-primary">
        <span>{cta}</span>
        <ArrowRight size={17} aria-hidden="true" />
      </button>
    </form>
  );
}
