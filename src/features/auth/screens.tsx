import { router, useLocalSearchParams } from "expo-router";
import { Button, InputOTP, Label, LinkButton, Typography } from "heroui-native";
import type { JSX } from "react";
import { useEffect, useRef, useState } from "react";
import { Modal, Pressable, ScrollView, View } from "react-native";

import { AuthField } from "@/components/auth/auth-field";
import { AuthScreen } from "@/components/auth/auth-screen";
import { GravityIcon } from "@/components/icons/gravity-icon";
import { accountPackageApi } from "@/features/account-packages/api";
import { PackagePicker } from "@/features/account-packages/package-picker";
import type { AccountPackage } from "@/features/account-packages/types";
import { authApi } from "@/features/auth/api";
import { useAuth } from "@/features/auth/auth-context";
import type { RegistrationLocker } from "@/features/auth/types";
import { LEGAL_VERSION } from "@/features/legal/content";

const normalizePhone = (value: string): string => value.replace(/\s/g, "");
const isValidPhone = (value: string): boolean => /^0\d{9}$/.test(normalizePhone(value));
const getErrorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : "Đã xảy ra lỗi. Vui lòng thử lại.";

export function WelcomeScreen(): JSX.Element {
  return (
    <AuthScreen
      title="Nhận hàng an tâm cùng Boxora"
      description="Theo dõi bưu kiện, mở tủ và quản lý đơn giao ngay trên điện thoại."
    >
      <View className="gap-3">
        <Button size="lg" onPress={() => router.push("/login")}>
          <Button.Label>Đăng nhập</Button.Label>
          <GravityIcon name="arrow-right" tone="accent-foreground" />
        </Button>
        <Button size="lg" variant="secondary" onPress={() => router.push("/register")}>
          <Button.Label>Tạo tài khoản cư dân</Button.Label>
        </Button>
      </View>
    </AuthScreen>
  );
}

export function LoginScreen(): JSX.Element {
  const { login } = useAuth();
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function submit(): Promise<void> {
    if (submitting) return;
    if (!isValidPhone(phone) || password.length < 8) {
      setError("Vui lòng nhập số điện thoại hợp lệ và mật khẩu từ 8 ký tự.");
      return;
    }

    setError("");
    setMessage("");
    setSubmitting(true);
    try {
      await login(normalizePhone(phone), password);
      setMessage("Đăng nhập thành công.");
    } catch (submitError) {
      setError(getErrorMessage(submitError));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthScreen
      canGoBack
      title="Chào mừng trở lại"
      description="Đăng nhập để quản lý và nhận bưu kiện của bạn."
    >
      <View className="gap-4">
        <AuthField
          label="Số điện thoại"
          icon="phone"
          placeholder="0912 345 678"
          keyboardType="phone-pad"
          autoCapitalize="none"
          autoComplete="tel"
          returnKeyType="next"
          value={phone}
          onChangeText={setPhone}
          error={phone && !isValidPhone(phone) ? "Số điện thoại phải gồm 10 chữ số." : undefined}
        />
        <AuthField
          label="Mật khẩu"
          icon="lock"
          placeholder="Nhập mật khẩu"
          secureTextEntry
          autoComplete="current-password"
          returnKeyType="done"
          value={password}
          onChangeText={setPassword}
          onSubmitEditing={() => void submit()}
          error={password && password.length < 8 ? "Mật khẩu phải có ít nhất 8 ký tự." : undefined}
        />
        <View className="-mt-1 flex-row justify-end">
          <LinkButton onPress={() => router.push("/forgot-password")}>Quên mật khẩu?</LinkButton>
        </View>
        {error ? (
          <Typography.Paragraph className="text-sm text-danger">{error}</Typography.Paragraph>
        ) : null}
        {message ? (
          <Typography.Paragraph className="text-sm text-success">{message}</Typography.Paragraph>
        ) : null}
        <Button size="lg" className="mt-1" isDisabled={submitting} onPress={() => void submit()}>
          <Button.Label>{submitting ? "Đang đăng nhập..." : "Đăng nhập"}</Button.Label>
          {!submitting && <GravityIcon name="arrow-right" tone="accent-foreground" />}
        </Button>
        <View className="mt-1 flex-row items-center justify-center gap-1">
          <Typography.Paragraph className="text-muted">Chưa có tài khoản?</Typography.Paragraph>
          <LinkButton onPress={() => router.push("/register")}>Đăng ký</LinkButton>
        </View>
      </View>
    </AuthScreen>
  );
}

export function RegisterScreen(): JSX.Element {
  const { setPendingRegistration } = useAuth();
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [viewedTerms, setViewedTerms] = useState(false);
  const [viewedPrivacy, setViewedPrivacy] = useState(false);
  const [lockers, setLockers] = useState<RegistrationLocker[]>([]);
  const [locker, setLocker] = useState<{ value: string; label: string }>();
  const [lockerModalOpen, setLockerModalOpen] = useState(false);
  const [plans, setPlans] = useState<AccountPackage[]>([]);
  const [plansLoading, setPlansLoading] = useState(true);
  const [plansError, setPlansError] = useState("");
  const [planId, setPlanId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    void authApi
      .getRegistrationLockers()
      .then(setLockers)
      .catch((loadError: unknown) => setError(getErrorMessage(loadError)));
  }, []);

  const fetchPlans = (isActive: () => boolean): void => {
    accountPackageApi
      .getPlans()
      .then((items) => {
        if (!isActive()) return;
        const active = items.filter((item) => item.isActive);
        setPlans(active);
        // Pre-select the free plan when there is one so the quickest path is a single tap.
        setPlanId((current) => current ?? active.find((item) => item.price === 0)?.id ?? null);
      })
      .catch((loadError: unknown) => {
        if (isActive()) setPlansError(getErrorMessage(loadError));
      })
      .finally(() => {
        if (isActive()) setPlansLoading(false);
      });
  };

  function retryPlans(): void {
    setPlansLoading(true);
    setPlansError("");
    fetchPlans(() => true);
  }

  useEffect(() => {
    let active = true;
    fetchPlans(() => active);
    return () => {
      active = false;
    };
  }, []);

  async function submit(): Promise<void> {
    const normalizedEmail = email.trim().toLowerCase();
    if (
      fullName.trim().length < 2 ||
      !isValidPhone(phone) ||
      !/^\S+@\S+\.\S+$/.test(normalizedEmail) ||
      password.length < 8 ||
      !locker
    ) {
      setError("Vui lòng kiểm tra lại thông tin đăng ký.");
      return;
    }
    if (password !== confirmation) {
      setError("Mật khẩu xác nhận không khớp.");
      return;
    }
    if (plans.length > 0 && !planId) {
      setError("Vui lòng chọn gói tài khoản.");
      return;
    }

    setError("");
    setSubmitting(true);
    try {
      const phoneNumber = normalizePhone(phone);
      await authApi.requestRegistrationOtp(phoneNumber, normalizedEmail);
      setPendingRegistration({
        phoneNumber,
        email: normalizedEmail,
        password,
        fullName: fullName.trim(),
        registeredLockerId: locker.value,
        accountPackageId: planId,
        termsVersion: LEGAL_VERSION,
        privacyVersion: LEGAL_VERSION,
        consentedAt: new Date().toISOString(),
      });
      router.push({
        pathname: "/verify-otp",
        params: { destination: normalizedEmail, flow: "register" },
      });
    } catch (submitError) {
      setError(getErrorMessage(submitError));
      setSubmitting(false);
    }
  }

  return (
    <AuthScreen
      canGoBack
      title="Tạo tài khoản cư dân"
      description="Xác thực bằng email, vẫn cần số điện thoại để nhận diện cư dân."
    >
      <View className="gap-4">
        <AuthField
          label="Họ và tên"
          icon="user"
          placeholder="Nguyễn Minh Anh"
          autoComplete="name"
          returnKeyType="next"
          value={fullName}
          onChangeText={setFullName}
          error={fullName && fullName.trim().length < 2 ? "Vui lòng nhập họ và tên." : undefined}
        />
        <AuthField
          label="Số điện thoại"
          icon="phone"
          placeholder="0912 345 678"
          keyboardType="phone-pad"
          autoCapitalize="none"
          autoComplete="tel"
          returnKeyType="next"
          value={phone}
          onChangeText={setPhone}
          error={phone && !isValidPhone(phone) ? "Số điện thoại phải gồm 10 chữ số." : undefined}
        />
        <AuthField
          label="Email"
          icon="envelope"
          placeholder="you@example.com"
          keyboardType="email-address"
          autoCapitalize="none"
          autoComplete="email"
          returnKeyType="next"
          value={email}
          onChangeText={setEmail}
          error={email && !/^\S+@\S+\.\S+$/.test(email.trim()) ? "Email không hợp lệ." : undefined}
        />
        <AuthField
          label="Mật khẩu"
          icon="lock"
          placeholder="Tối thiểu 8 ký tự"
          secureTextEntry
          autoComplete="new-password"
          returnKeyType="next"
          value={password}
          onChangeText={setPassword}
          error={password && password.length < 8 ? "Mật khẩu phải có ít nhất 8 ký tự." : undefined}
        />
        <AuthField
          label="Xác nhận mật khẩu"
          icon="lock"
          placeholder="Nhập lại mật khẩu"
          secureTextEntry
          autoComplete="new-password"
          returnKeyType="done"
          value={confirmation}
          onChangeText={setConfirmation}
          error={
            confirmation && confirmation !== password ? "Mật khẩu xác nhận không khớp." : undefined
          }
        />
        <View className="gap-1.5">
          <Label className="font-medium">Locker đăng ký</Label>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Chọn locker gần bạn"
            disabled={submitting}
            onPress={() => setLockerModalOpen(true)}
            className="h-14 w-full flex-row items-center justify-between rounded-xl border border-border bg-field px-4"
          >
            <Typography.Paragraph
              className={`flex-1 pr-2 text-base ${locker ? "text-foreground" : "text-muted"}`}
              numberOfLines={1}
            >
              {locker
                ? locker.label
                : lockers.length
                  ? "Chọn locker gần bạn"
                  : "Đang tải locker..."}
            </Typography.Paragraph>
            <GravityIcon name="chevron-right" size={18} tone="muted" />
          </Pressable>

          <Modal
            visible={lockerModalOpen}
            transparent
            animationType="slide"
            onRequestClose={() => setLockerModalOpen(false)}
          >
            <View className="flex-1 justify-end bg-black/50">
              <Pressable className="flex-1" onPress={() => setLockerModalOpen(false)} />
              <View className="max-h-[75%] rounded-t-[26px] border-t border-border bg-surface px-5 pb-8 pt-4">
                <View className="mx-auto mb-3 h-1 w-10 rounded-full bg-surface-tertiary" />
                <View className="mb-3 flex-row items-center justify-between">
                  <Typography.Heading className="text-lg font-semibold text-foreground">
                    Chọn locker gần bạn
                  </Typography.Heading>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Đóng"
                    onPress={() => setLockerModalOpen(false)}
                    className="rounded-xl bg-surface-secondary px-3 py-1.5"
                  >
                    <Typography.Paragraph className="text-sm font-medium text-foreground">
                      Đóng
                    </Typography.Paragraph>
                  </Pressable>
                </View>
                {lockers.length === 0 ? (
                  <View className="items-center py-8">
                    <Typography.Paragraph className="text-sm text-muted">
                      Đang tải danh sách tủ khóa…
                    </Typography.Paragraph>
                  </View>
                ) : (
                  <ScrollView contentContainerClassName="gap-2.5 pb-2">
                    {lockers.map((item) => {
                      const selected = locker?.value === item.id;
                      return (
                        <Pressable
                          key={item.id}
                          accessibilityRole="button"
                          onPress={() => {
                            setLocker({ value: item.id, label: `${item.code} · ${item.address}` });
                            setLockerModalOpen(false);
                          }}
                          className={`flex-row items-center justify-between rounded-[16px] border p-4 ${
                            selected
                              ? "border-accent bg-accent-soft"
                              : "border-border bg-surface-secondary/50"
                          }`}
                        >
                          <View className="flex-1 pr-3">
                            <Typography.Paragraph className="text-base font-semibold text-foreground">
                              {item.code}
                            </Typography.Paragraph>
                            <Typography.Paragraph className="mt-0.5 text-xs text-muted">
                              {item.address}
                            </Typography.Paragraph>
                          </View>
                          {selected ? <GravityIcon name="check" size={18} tone="accent" /> : null}
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                )}
              </View>
            </View>
          </Modal>
        </View>
        <PackagePicker
          plans={plans}
          selectedId={planId}
          onSelect={setPlanId}
          loading={plansLoading}
          error={plansError}
          onRetry={retryPlans}
          disabled={submitting}
          allowDefault={false}
        />
        <Typography.Paragraph className="text-sm text-muted">
          {plans.some((item) => item.id === planId && item.price > 0)
            ? "Gói trả phí sẽ mở trang thanh toán ngay sau khi đăng ký thành công."
            : "Cần có gói đang hiệu lực để nhận thêm bưu kiện. Bạn có thể đổi hoặc thêm gói trong Tài khoản."}
        </Typography.Paragraph>
        <View className="gap-2">
          <LinkButton
            accessibilityLabel="Đọc điều khoản sử dụng"
            onPress={() => {
              setViewedTerms(true);
              router.push("/legal/terms");
            }}
          >
            <LinkButton.Label className="text-link underline">
              Đọc điều khoản sử dụng (v{LEGAL_VERSION})
            </LinkButton.Label>
          </LinkButton>
          <LinkButton
            accessibilityLabel="Đọc chính sách bảo mật"
            onPress={() => {
              setViewedPrivacy(true);
              router.push("/legal/privacy");
            }}
          >
            <LinkButton.Label className="text-link underline">
              Đọc chính sách bảo mật (v{LEGAL_VERSION})
            </LinkButton.Label>
          </LinkButton>
        </View>
        {(() => {
          const consentDisabled = !viewedTerms || !viewedPrivacy || submitting;
          return (
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: accepted, disabled: consentDisabled }}
              accessibilityLabel="Đồng ý với điều khoản sử dụng và chính sách bảo mật"
              disabled={consentDisabled}
              onPress={() => setAccepted((prev) => !prev)}
              className={`flex-row items-start gap-3 py-1 ${consentDisabled ? "opacity-50" : ""}`}
            >
              <View
                className={`mt-0.5 h-[22px] w-[22px] items-center justify-center rounded-[6px] border-2 ${
                  accepted ? "border-accent bg-accent" : "border-muted bg-surface"
                }`}
              >
                {accepted ? <GravityIcon name="check" size={14} tone="accent-foreground" /> : null}
              </View>
              <Typography.Paragraph className="flex-1 text-sm text-foreground">
                Tôi đồng ý với điều khoản sử dụng và chính sách bảo mật (đã đọc cả hai tài liệu)
              </Typography.Paragraph>
            </Pressable>
          );
        })()}
        {error ? (
          <Typography.Paragraph className="text-sm text-danger">{error}</Typography.Paragraph>
        ) : null}
        <Button size="lg" isDisabled={!accepted || submitting} onPress={() => void submit()}>
          <Button.Label>{submitting ? "Đang tạo tài khoản..." : "Đăng ký"}</Button.Label>
        </Button>
        <View className="flex-row items-center justify-center gap-1">
          <Typography.Paragraph className="text-muted">Đã có tài khoản?</Typography.Paragraph>
          <LinkButton onPress={() => router.replace("/login")}>Đăng nhập</LinkButton>
        </View>
      </View>
    </AuthScreen>
  );
}

export function VerifyOtpScreen(): JSX.Element {
  const { pendingRegistration, register, setPendingReset } = useAuth();
  const {
    phone = "số điện thoại của bạn",
    destination,
    flow,
  } = useLocalSearchParams<{
    phone?: string;
    destination?: string;
    flow?: string;
  }>();
  const [otp, setOtp] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(60);
  const resendPending = useRef(false);
  useEffect(() => {
    const timer = setInterval(() => setCooldown((value) => Math.max(0, value - 1)), 1000);
    return () => clearInterval(timer);
  }, []);

  async function submit(): Promise<void> {
    if (submitting || resendPending.current || otp.length !== 6) return;
    setSubmitting(true);
    setError("");
    setMessage("");
    try {
      if (flow === "reset") {
        setPendingReset({ phoneNumber: String(phone), otpCode: otp });
        router.replace("/reset-password");
      } else {
        if (!pendingRegistration)
          throw new Error("Thông tin đăng ký đã hết hạn. Vui lòng đăng ký lại.");
        await register(otp);
        setMessage("Đăng ký thành công.");
      }
    } catch (submitError) {
      setError(getErrorMessage(submitError));
    } finally {
      setSubmitting(false);
    }
  }

  async function resend(): Promise<void> {
    if (resendPending.current || cooldown > 0 || submitting) return;
    resendPending.current = true;
    // A failed response can still mean the server sent a code; throttle attempts too.
    setCooldown(60);
    setResending(true);
    setError("");
    setMessage("");
    try {
      if (flow === "reset") await authApi.forgotPassword(String(phone));
      else if (pendingRegistration)
        await authApi.requestRegistrationOtp(
          pendingRegistration.phoneNumber,
          pendingRegistration.email
        );
      setMessage("Mã xác thực mới đã được gửi.");
    } catch (resendError) {
      setError(getErrorMessage(resendError));
    } finally {
      resendPending.current = false;
      setResending(false);
    }
  }

  return (
    <AuthScreen
      canGoBack
      title={flow === "register" ? "Xác thực email" : "Xác thực SĐT"}
      description={`Nhập mã đã được gửi đến ${flow === "register" ? destination : phone}.`}
    >
      <View className="items-center gap-7">
        <InputOTP
          maxLength={6}
          value={otp}
          onChange={setOtp}
          inputMode="numeric"
          textInputProps={{ accessibilityLabel: "Mã xác thực 6 chữ số" }}
        >
          <InputOTP.Group>
            {Array.from({ length: 6 }, (_, index) => (
              <InputOTP.Slot key={index} index={index} />
            ))}
          </InputOTP.Group>
        </InputOTP>
        {error ? (
          <Typography.Paragraph className="text-sm text-danger">{error}</Typography.Paragraph>
        ) : null}
        {message ? (
          <Typography.Paragraph className="text-sm text-success">{message}</Typography.Paragraph>
        ) : null}
        <View className="items-center gap-1">
          <Typography.Paragraph className="text-muted">Bạn chưa nhận được mã?</Typography.Paragraph>
          <LinkButton
            isDisabled={resending || submitting || cooldown > 0}
            onPress={() => void resend()}
          >
            {resending
              ? "Đang gửi mã..."
              : cooldown > 0
                ? `Gửi lại sau ${cooldown}s`
                : "Gửi lại mã"}
          </LinkButton>
        </View>
        <Button
          className="w-full"
          size="lg"
          isDisabled={otp.length !== 6 || submitting || resending}
          onPress={() => void submit()}
        >
          <Button.Label>{submitting ? "Đang xác thực..." : "Xác nhận"}</Button.Label>
        </Button>
      </View>
    </AuthScreen>
  );
}

export function ForgotPasswordScreen(): JSX.Element {
  const { setPendingReset } = useAuth();
  const [phone, setPhone] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function submit(): Promise<void> {
    if (!isValidPhone(phone)) return;
    setSubmitting(true);
    setError("");
    try {
      const phoneNumber = normalizePhone(phone);
      await authApi.forgotPassword(phoneNumber);
      setPendingReset({ phoneNumber });
      router.push({ pathname: "/verify-otp", params: { phone: phoneNumber, flow: "reset" } });
    } catch (submitError) {
      setError(getErrorMessage(submitError));
      setSubmitting(false);
    }
  }

  return (
    <AuthScreen
      canGoBack
      title="Quên mật khẩu?"
      description="Nhập số điện thoại để nhận mã xác thực gồm 6 chữ số."
    >
      <View className="gap-6">
        <AuthField
          label="Số điện thoại"
          icon="phone"
          placeholder="0912 345 678"
          keyboardType="phone-pad"
          autoCapitalize="none"
          autoComplete="tel"
          returnKeyType="done"
          value={phone}
          onChangeText={setPhone}
          onSubmitEditing={() => void submit()}
          error={phone && !isValidPhone(phone) ? "Số điện thoại phải gồm 10 chữ số." : undefined}
        />
        {error ? (
          <Typography.Paragraph className="text-sm text-danger">{error}</Typography.Paragraph>
        ) : null}
        <Button
          size="lg"
          isDisabled={!isValidPhone(phone) || submitting}
          onPress={() => void submit()}
        >
          <Button.Label>{submitting ? "Đang gửi mã..." : "Gửi mã xác thực"}</Button.Label>
        </Button>
      </View>
    </AuthScreen>
  );
}

export function ResetPasswordScreen(): JSX.Element {
  const { pendingReset, setPendingReset } = useAuth();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function submit(): Promise<void> {
    if (password.length < 8 || password !== confirmation) return;
    if (!pendingReset?.otpCode) {
      setError("Phiên đặt lại mật khẩu đã hết hạn. Vui lòng yêu cầu mã mới.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      await authApi.resetPassword(pendingReset.phoneNumber, pendingReset.otpCode, password);
      setPendingReset(null);
      setMessage("Đổi mật khẩu thành công.");
      router.replace("/login");
    } catch (submitError) {
      setError(getErrorMessage(submitError));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthScreen
      canGoBack
      title="Tạo mật khẩu mới"
      description="Mật khẩu mới phải có ít nhất 8 ký tự."
    >
      <View className="gap-5">
        <AuthField
          label="Mật khẩu mới"
          icon="lock"
          placeholder="Tối thiểu 8 ký tự"
          secureTextEntry
          autoComplete="new-password"
          returnKeyType="next"
          value={password}
          onChangeText={setPassword}
          error={password && password.length < 8 ? "Mật khẩu phải có ít nhất 8 ký tự." : undefined}
        />
        <AuthField
          label="Xác nhận mật khẩu"
          icon="lock"
          placeholder="Nhập lại mật khẩu"
          secureTextEntry
          autoComplete="new-password"
          returnKeyType="done"
          value={confirmation}
          onChangeText={setConfirmation}
          onSubmitEditing={() => void submit()}
          error={
            confirmation && confirmation !== password ? "Mật khẩu xác nhận không khớp." : undefined
          }
        />
        {message ? (
          <Typography.Paragraph className="text-sm text-success">{message}</Typography.Paragraph>
        ) : null}
        {error ? (
          <Typography.Paragraph className="text-sm text-danger">{error}</Typography.Paragraph>
        ) : null}
        <Button
          size="lg"
          isDisabled={password.length < 8 || confirmation !== password || submitting}
          onPress={() => void submit()}
        >
          <Button.Label>{submitting ? "Đang đổi mật khẩu..." : "Đổi mật khẩu"}</Button.Label>
        </Button>
      </View>
    </AuthScreen>
  );
}
