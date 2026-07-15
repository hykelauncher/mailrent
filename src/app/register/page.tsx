import { AuthForm } from "@/components/auth-form";

export default function RegisterPage() {
  return (
    <div>
      <h1 className="mb-6 text-center text-2xl font-semibold">Create an account</h1>
      <AuthForm mode="register" />
    </div>
  );
}
