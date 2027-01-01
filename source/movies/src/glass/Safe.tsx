import React from 'react';

type Props = { name: string, children: React.ReactNode, fallback?: (again: () => void) => React.ReactNode };

// React takes the whole app off the screen when one part of it breaks, which leaves a gray window.
// With this around a part only that part goes away, and the film plays on.
class Safe extends React.Component<Props, { broken: boolean }> {
    state = { broken: false };

    static getDerivedStateFromError() {
        return { broken: true };
    }

    componentDidCatch(error: Error) {
        console.error(`${this.props.name} broke`, error);
    }

    again = () => this.setState({ broken: false });

    render() {
        if (!this.state.broken) return this.props.children;
        return this.props.fallback?.(this.again) ?? null;
    }
}

export default Safe;
