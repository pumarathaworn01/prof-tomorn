"use client";

import Link from "next/link";
import { useT } from "./providers";
import { Button, Card } from "./ui";

export function NoGroup() {
  const t = useT();
  return (
    <div className="mx-auto flex min-h-dvh max-w-md items-center px-4">
      <Card className="w-full space-y-4 text-center">
        <h1 className="text-xl font-bold">{t.app.name}</h1>
        <p className="text-muted">{t.login.noGroup}</p>
        <form action="/api/auth/logout" method="post" className="flex justify-center gap-2">
          <Button type="submit" variant="secondary">{t.nav.logout}</Button>
          <Button asChild variant="soft"><Link href="/login">{t.login.title}</Link></Button>
        </form>
      </Card>
    </div>
  );
}
