import os
import subprocess
import sys
import unittest

from deployment_preflight import errors, https_origin, publishable_key


class DeploymentPreflightTests(unittest.TestCase):
    api = {
        "SCENESEEN_ENV": "production", "AUTH_PROVIDER": "supabase",
        "DATABASE_URL": "postgresql://postgres@example.com/app",
        "WEB_URL": "https://web.example.com", "API_URL": "https://api.example.com",
        "SUPABASE_URL": "https://project.supabase.co", "JWT_SECRET": "a" * 48,
        "STORAGE": "supabase", "SUPABASE_SERVICE_KEY": "test-service-key",
    }

    def test_valid_components(self):
        self.assertEqual(errors("api", self.api), [])
        self.assertEqual(errors("web", {"AUTH_PROVIDER":"supabase","SUPABASE_URL":"https://project.supabase.co",
            "SUPABASE_PUBLISHABLE_KEY":"sb_publishable_placeholder","API_URL": "https://api.example.com",
            "NEXT_PUBLIC_API_URL": "https://api.example.com", "NEXT_PUBLIC_WEB_URL": "https://web.example.com"}), [])
        self.assertEqual(errors("mobile", {"EXPO_PUBLIC_API_URL": "https://api.example.com",
            "EXPO_PUBLIC_PLATFORM": "1", "EXPO_PUBLIC_SUPABASE_URL": "https://project.supabase.co",
            "EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY": "sb_publishable_placeholder"}), [])

    def test_staging_templates_are_complete_and_refused_until_filled(self):
        filled = {"DATABASE_URL": "postgresql://app@db.example.com/app", "SUPABASE_URL": "https://project.supabase.co", "EXPO_PUBLIC_SUPABASE_URL": "https://project.supabase.co",
                  "SUPABASE_PUBLISHABLE_KEY": "sb_publishable_placeholder", "EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY": "sb_publishable_placeholder"}
        folder = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "infra", "staging")
        for component in ("api", "web", "mobile"):
            with open(os.path.join(folder, component + ".env.template")) as f:
                env = dict(line.strip().split("=", 1) for line in f if "=" in line and not line.startswith("#"))
            self.assertTrue(any("placeholder" in problem for problem in errors(component, env)))
            for key, value in env.items():
                if value.startswith("<"):
                    env[key] = filled.get(key) or ("a" * 48 if "SECRET" in key or "SERVICE_KEY" in key else "https://staging.example.com")
            self.assertEqual(errors(component, env), [], component)

    def test_production_controls(self):
        invalid = {"SCENESEEN_DEV": "1", "SCENESEEN_PREVIEW_ACCOUNTS": "/private/test",
            "SCENESEEN_OWNER_SETUP": "1", "SUPABASE_SERVICE_KEY": "", "AI_INLINE_JOBS": "1",
            "CORS_ORIGINS": "*", "RATE_LIMIT": "0", "ALLOW_PRIVATE_IMPORT_HOSTS": "1"}
        self.assertEqual({p.split()[0] for p in errors("api", self.api | invalid)}, set(invalid))

    def test_invalid_origins(self):
        invalid = ["http://example.com", "https://localhost", "https://127.0.0.1",
            "https://[::1]", "https://user:pass@example.com", "https://example.com:bad",
            "https://example.com/path", "https://example.com?q=1"]
        for url in invalid:
            with self.subTest(url=url):
                self.assertFalse(https_origin(url))

    def test_key_classification(self):
        self.assertTrue(publishable_key("header.eyJyb2xlIjoiYW5vbiJ9.signature"))
        self.assertFalse(publishable_key("header.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.signature"))
        self.assertFalse(publishable_key("sb_secret_not_for_clients"))
        self.assertFalse(publishable_key("bad.value.ok"))

    def test_cli_never_prints_values(self):
        result = subprocess.run(
            [sys.executable, "scripts/deployment_preflight.py", "api"],
            env={"PATH": os.environ["PATH"], "NEXT_PUBLIC_DATABASE_URL": "canary-secret-value"},
            capture_output=True, text=True,
        )
        self.assertEqual(result.returncode, 1)
        self.assertIn("NEXT_PUBLIC_DATABASE_URL", result.stdout)
        self.assertNotIn("canary-secret-value", result.stdout + result.stderr)


if __name__ == "__main__":
    unittest.main()

