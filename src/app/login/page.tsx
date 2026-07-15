import { AuthForm } from "@/components/auth-form";

export default function LoginPage() {
  return (
    <div>
      <h1 className="mb-6 text-center text-2xl font-semibold">Log in</h1>
      <AuthForm mode="login" />
    </div>
  );
}
