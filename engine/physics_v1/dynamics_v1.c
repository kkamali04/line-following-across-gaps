#include "dynamics_v1.h"
#include <math.h>
#include <stdint.h>
#include <stddef.h>

static int overlaps(const void *a, size_t na, const void *b, size_t nb)
{
    uintptr_t aa = (uintptr_t)a, bb = (uintptr_t)b;
    return aa <= bb ? bb - aa < na : aa - bb < nb;
}

static double clamp_pwm(double p)
{
    return p > 1000.0 ? 1000.0 : (p < -1000.0 ? -1000.0 : p);
}

static double sinc(double z)
{
    if (fabs(z) < 1e-4) {
        double z2 = z*z;
        return 1.0 - z2/6.0 + z2*z2/120.0;
    }
    return sin(z)/z;
}

static int wheel(double v, double target, double dt, double tau,
                 double *end, double *travel)
{
    if (tau == 0.0) {
        *end = target;
        *travel = target*dt;
    } else {
        double r = dt/tau;
        if (!isfinite(r)) return 0;
        double a = -expm1(-r);
        double delta = target-v;
        /* the mean target fraction avoids subtracting nearly equal travels. */
        double f;
        if (r < 1e-4) {
            f = r*(0.5 + r*(-1.0/6.0 + r*(1.0/24.0 - r/120.0)));
        } else {
            f = 1.0-a/r;
        }
        *end = v + delta*a;
        *travel = dt*(v + delta*f);
        if (!isfinite(delta)) return 0;
    }
    return isfinite(*end) && isfinite(*travel);
}

int dynamics_v1_step(dynamics_v1_state *s, dynamics_v1_output *out,
                     const dynamics_v1_params *p, double dt,
                     double lp, double rp)
{
    dynamics_v1_state n;
    dynamics_v1_output o;
    double d, phi, half, distance, angle;
    if (!s || !out || !p || overlaps(s, sizeof(*s), out, sizeof(*out))) return 0;
    if (!isfinite(dt) || dt <= 0.0 || !isfinite(lp) || !isfinite(rp) ||
        !isfinite(p->track_m) || p->track_m <= 0.0 ||
        !isfinite(p->max_speed_mps) || p->max_speed_mps <= 0.0 ||
        !isfinite(p->tau_s) || p->tau_s < 0.0 ||
        !isfinite(s->x_m) || !isfinite(s->y_m) || !isfinite(s->heading_rad) ||
        !isfinite(s->left_mps) || !isfinite(s->right_mps)) return 0;
    n = *s;
    o.left_pwm = clamp_pwm(lp);
    o.right_pwm = clamp_pwm(rp);
    o.left_target_mps = (o.left_pwm/1000.0)*p->max_speed_mps;
    o.right_target_mps = (o.right_pwm/1000.0)*p->max_speed_mps;
    if (!wheel(s->left_mps, o.left_target_mps, dt, p->tau_s,
               &n.left_mps, &o.left_travel_m) ||
        !wheel(s->right_mps, o.right_target_mps, dt, p->tau_s,
               &n.right_mps, &o.right_travel_m)) return 0;
    d = o.left_travel_m/2.0 + o.right_travel_m/2.0;
    phi = (o.right_travel_m-o.left_travel_m)/p->track_m;
    half = phi/2.0;
    angle = s->heading_rad+half;
    if (!isfinite(d) || !isfinite(phi) || !isfinite(angle)) return 0;
    distance = d*sinc(half);
    n.x_m += distance*cos(angle);
    n.y_m += distance*sin(angle);
    n.heading_rad += phi;
    if (!isfinite(n.x_m) || !isfinite(n.y_m) || !isfinite(n.heading_rad)) return 0;
    /* commit only after every check, preserving both caller objects on failure. */
    *s = n;
    *out = o;
    return 1;
}
